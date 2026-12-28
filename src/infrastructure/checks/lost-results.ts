import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, definitionsOf, enclosingFunction, Fact, factAt, forEachOwn, FunctionNode, inlineCallback, isGuardedByCatch, nodesOf, shorten } from './ast';
import { functionsBehind, unwrap } from './callees';
import { neverRejects } from './rejection';

/** Sin sus tipos instalados, TypeScript no sabe que estas funciones devuelven una promesa. */
const PASSWORD_CHECK = /^(bcrypt|bcryptjs|argon2)\.(compare|verify)$/;
const CALLBACK_METHODS = new Set(['filter', 'find', 'findIndex', 'findLast', 'some', 'every']);

const isStatement = (call: Node): boolean => Node.isExpressionStatement(call.getParent());

function isStrict(node: Node): boolean {
  const { strict, strictNullChecks } = node.getProject().getCompilerOptions();
  return strictNullChecks ?? strict ?? false;
}

/** Devuelve siempre una promesa. Sin `strict`, un `Map.get()` que puede no traer nada también lo parece. */
function returnsPromise(call: CallExpression): boolean {
  if (PASSWORD_CHECK.test(call.getExpression().getText())) return call.getArguments().length === 2;
  if (call.getReturnType().getSymbol()?.getName() !== 'Promise') return false;
  const declaration = call.getProject().getTypeChecker().getResolvedSignature(call)?.getDeclaration();
  const isDeclared = Node.isReturnTyped(declaration) && /^Promise\s*</.test(declaration.getReturnTypeNode()?.getText() ?? '');
  return isDeclared || (Node.isAsyncable(declaration) && declaration.isAsync()) || isStrict(call);
}

/** La llamada que originó la promesa, escrita aquí o guardada antes en una constante. */
function promiseBehind(node: Node | undefined): CallExpression | undefined {
  const value = unwrap(node);
  if (Node.isCallExpression(value)) return returnsPromise(value) ? value : undefined;
  const declaration = value && definitionsOf(value)[0];
  const isConstant = Node.isVariableDeclaration(declaration) && declaration.getVariableStatement()?.getDeclarationKind() === 'const';
  return isConstant && Node.isCallExpression(unwrap(declaration.getInitializer())) ? promiseBehind(declaration.getInitializer()) : undefined;
}

/** `if (canEdit(user))` sin await: una promesa siempre cuenta como verdadera. */
function promiseConditions(sf: SourceFile): Fact[] {
  const conditions: (Node | undefined)[] = [
    ...nodesOf(sf, SyntaxKind.IfStatement).map((node) => node.getExpression()),
    ...nodesOf(sf, SyntaxKind.WhileStatement).map((node) => node.getExpression()),
    ...nodesOf(sf, SyntaxKind.ConditionalExpression).map((node) => node.getCondition()),
    ...nodesOf(sf, SyntaxKind.PrefixUnaryExpression).filter((node) => node.getOperatorToken() === SyntaxKind.ExclamationToken).map((node) => node.getOperand()),
    ...nodesOf(sf, SyntaxKind.BinaryExpression).filter((node) => /^(&&|\|\|)$/.test(node.getOperatorToken().getText())).map((node) => node.getLeft()),
  ];
  return conditions.flatMap((condition) => {
    const call = promiseBehind(condition);
    return condition && call ? [factAt('promise-condition', condition, shorten(call.getExpression().getText()))] : [];
  });
}

/** `if (!schema.safeParse(id))`: el resultado es un objeto, salga bien o mal. */
function resultConditions(call: CallExpression, callee: string): Fact[] {
  if (!/\.safeParse$/.test(callee)) return [];
  const parent = call.getParent();
  const isNegated = Node.isPrefixUnaryExpression(parent) && parent.getOperatorToken() === SyntaxKind.ExclamationToken;
  const isTested = (Node.isIfStatement(parent) && parent.getExpression() === call) || (Node.isConditionalExpression(parent) && parent.getCondition() === call);
  return isNegated || isTested ? [factAt('result-condition', call, `${shorten(callee)}()`)] : [];
}

/** `new NotFoundException('…');` suelto: el error se crea y se tira. */
const unthrownErrors = (sf: SourceFile): Fact[] => nodesOf(sf, SyntaxKind.NewExpression)
  .filter((creation) => isStatement(creation) && /(Error|Exception)$/.test(creation.getExpression().getText()))
  .map((creation) => factAt('unthrown-error', creation, creation.getExpression().getText()));

/** `await [load(), save()]`: await no mira dentro de una lista. */
const awaitedLists = (sf: SourceFile): Fact[] => nodesOf(sf, SyntaxKind.AwaitExpression).flatMap((awaited) => {
  const item = awaited.getExpression().getType().getArrayElementType();
  return item?.getSymbol()?.getName() === 'Promise' ? [factAt('awaited-list', awaited, shorten(awaited.getExpression().getText()))] : [];
});

/** Una pausa: `(ms) => new Promise((resolve) => setTimeout(resolve, ms))`. */
function isPause(fn: FunctionNode): boolean {
  const body = fn.getBody();
  const returned = Node.isBlock(body) && body.getStatements().length === 1 ? body.getStatements()[0].asKind(SyntaxKind.ReturnStatement)?.getExpression() : body;
  return /^new Promise\b[^]*\bsetTimeout\(/.test(returned?.getText() ?? '');
}

/** `wait(500);` sin await no detiene nada. */
function skippedPauses(call: CallExpression, callee: string): Fact[] {
  if (!isStatement(call) || !/^[\w.]+$/.test(callee)) return [];
  const functions = functionsBehind(call.getExpression());
  return functions?.length && functions.every(isPause) ? [factAt('skipped-pause', call, `${callee}()`)] : [];
}

function givesNothing(callback: FunctionNode): boolean {
  if (!Node.isBlock(callback.getBody()) || (Node.isAsyncable(callback) && callback.isAsync())) return false;
  let answers = false;
  forEachOwn(callback, (node) => { if (Node.isThrowStatement(node) || (Node.isReturnStatement(node) && node.getExpression())) answers = true; });
  return !answers;
}

/** Lo que devuelve `.map()` se guarda, se pinta o se sigue usando. */
function isUsed(call: CallExpression): boolean {
  const parent = call.getParent();
  if (Node.isJsxExpression(parent)) return !Node.isJsxAttribute(parent.getParent());
  return Node.isVariableDeclaration(parent) || Node.isPropertyAccessExpression(parent) || Node.isSpreadElement(parent);
}

/** `items.map((item) => { <Row /> })`: con llaves y sin return, la lista sale vacía. */
function blankCallbacks(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  const callback = inlineCallback(call);
  if (!callback || !Node.isPropertyAccessExpression(callee)) return [];
  const isRelevant = callee.getName() === 'map' ? isUsed(call) : CALLBACK_METHODS.has(callee.getName()) && !isStatement(call);
  if (!isRelevant || !givesNothing(callback) || !callee.getExpression().getType().isArray()) return [];
  return [factAt('blank-callback', call, shorten(callee.getText()))];
}

/** `prices.sort()` ordena como texto: 100 queda antes que 20. */
function textSorts(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee) || !/^(sort|toSorted)$/.test(callee.getName()) || call.getArguments().length > 0) return [];
  const item = callee.getExpression().getType().getArrayElementType();
  const isNumeric = !!item && (item.isNumber() || item.isNumberLiteral());
  return isNumeric ? [factAt('text-sort', call, shorten(`${callee.getText()}()`))] : [];
}

/** `for (let i = 0; i <= items.length; i++)` lee una posición que no existe. */
function pastTheEnd(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.ForStatement).flatMap((loop) => {
    const [, index, list] = /^(\w+)\s*<=\s*([\w.]+)\.length$/.exec(loop.getCondition()?.getText() ?? '') ?? [];
    if (!index || !new RegExp(`\\b${index}\\s*=\\s*0\\b`).test(loop.getInitializer()?.getText() ?? '')) return [];
    const isRead = loop.getStatement().getDescendantsOfKind(SyntaxKind.ElementAccessExpression)
      .some((access) => access.getText() === `${list}[${index}]` && !access.hasQuestionDotToken() && !/^\s*(\?\?|\?\.|\|\|)/.test(access.getSourceFile().getFullText().slice(access.getEnd())));
    const isAware = new RegExp(`\\b${index}\\s*(===?|<|!==?|>=)\\s*${list.replace(/\./g, '\\.')}\\.length`).test(loop.getStatement().getText());
    return isRead && !isAware ? [factAt('past-the-end', loop, `${list}[${index}]`)] : [];
  });
}

/** Un catch que solo vuelve a lanzar el mismo error no cambia nada. */
function onlyRethrows(statement: Node): boolean {
  const holder = statement.getAncestors().find((ancestor) => Node.isTryStatement(ancestor) && ancestor.getCatchClause());
  const statements = Node.isTryStatement(holder) ? holder.getCatchClause()?.getBlock().getStatements() ?? [] : [];
  return statements.length === 1 && Node.isThrowStatement(statements[0]) && Node.isIdentifier(statements[0].getExpression());
}

/** Si el try ya espera otra cosa, el catch puede ser solo para ella: `await refresh(); return retry();` */
function isOnlyWait(statement: Node): boolean {
  const holder = statement.getAncestors().find((ancestor) => Node.isTryStatement(ancestor) && ancestor.getCatchClause());
  return Node.isTryStatement(holder) && holder.getTryBlock().getDescendantsOfKind(SyntaxKind.AwaitExpression).length === 0;
}

/** `try { return save(); } catch`: sin await, el error ya salió de la función y ese catch no corre. */
function unwatchedReturns(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.ReturnStatement).flatMap((statement) => {
    const value = unwrap(statement.getExpression());
    const fn = enclosingFunction(statement);
    if (!fn || !Node.isCallExpression(value) || !isGuardedByCatch(statement, fn) || onlyRethrows(statement) || !isOnlyWait(statement)) return [];
    const type = value.getType();
    const isLate = !type.isAny() && !type.isUnion() && type.getProperty('then') !== undefined;
    return isLate && !neverRejects(value) ? [factAt('unwatched-return', statement, shorten(value.getExpression().getText()))] : [];
  });
}

const HONO_ANSWER = /^(c|ctx|context)\.(json|text|html|body|redirect|notFound|newResponse)$/;
const ANSWER = /^(NextResponse|Response)\.(json|redirect|rewrite|next)$|^Astro\.(redirect|rewrite)$/;

/** `c.json(datos);` sin return: la respuesta se crea y se tira. */
function lostResponses(call: CallExpression, callee: string): Fact[] {
  if (!isStatement(call)) return [];
  const isHono = HONO_ANSWER.test(callee) && /from\s+['"](hono|@hono\/)/.test(call.getSourceFile().getFullText());
  return isHono || ANSWER.test(callee) ? [factAt('lost-response', call, `${callee}()`)] : [];
}

const NAVIGATES = /^(redirect|permanentRedirect|notFound|forbidden|unauthorized)$/;

/** En Next, `redirect()` funciona lanzando un error: dentro de un try, su catch se lo queda. */
function swallowedRedirects(call: CallExpression, callee: string): Fact[] {
  const name = call.getExpression();
  if (!NAVIGATES.test(callee) || !isGuardedByCatch(call, enclosingFunction(call))) return [];
  const isNext = name.getSymbol()?.getDeclarations().some((declaration) => declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)?.getModuleSpecifierValue() === 'next/navigation');
  const holder = call.getAncestors().find((ancestor) => Node.isTryStatement(ancestor) && ancestor.getCatchClause());
  const handler = Node.isTryStatement(holder) ? holder.getCatchClause()?.getText() ?? '' : '';
  return isNext && !/\bthrow\b|rethrow|isRedirectError|NEXT_REDIRECT/.test(handler) ? [factAt('swallowed-redirect', call, `${callee}()`)] : [];
}

/** Resultados que nadie recibe: compila, no da error y simplemente no pasa lo que se esperaba. */
export const lostResultFacts = (sf: SourceFile): Fact[] => [
  ...promiseConditions(sf),
  ...pastTheEnd(sf),
  ...unwatchedReturns(sf),
  ...unthrownErrors(sf),
  ...awaitedLists(sf),
  ...checkCalls(sf, [resultConditions, skippedPauses, blankCallbacks, textSorts, lostResponses, swallowedRedirects]),
];
