import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, definitionsOf, enclosingFunction, Fact, factAt, functionName, inlineCallback, isEffect, isEmptyFunction, isGuardedByCatch, nodesOf, shorten } from './ast';
import { effectRaces } from './effect-race';
import { fetchResponseFacts } from './fetch-response';
import { isFixedList } from './fixed-list';
import { stuckLoadingFacts } from './stuck-loading';
import { writtenSecret } from './written-secrets';

/** Direcciones locales y espacios de nombres XML: ahí http:// no viaja por la red. */
const CLEARTEXT_URL = /^http:\/\/(?!localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.|0\.0\.0\.0|schemas\.|www\.w3\.org)[\w[]/i;
const SENSITIVE_KEY = /token|refresh|password|secret|jwt|credential/i;

/**
 * Formatos de credenciales reconocibles. Los prefijos se arman por partes para
 * que los escáneres de secretos no marquen este mismo archivo.
 */
const SECRET_FORMATS = [
  `${['AI', 'za', 'Sy'].join('')}[A-Za-z0-9_-]{30,}`,
  `${['sk', 'live'].join('_')}_[A-Za-z0-9]{20,}`,
  `${['rk', 'live'].join('_')}_[A-Za-z0-9]{20,}`,
  'eyJ[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{20,}',
  `${['AK', 'IA'].join('')}[A-Z0-9]{16}`,
  `${['gh', '[pousr]'].join('')}_[A-Za-z0-9]{36,}`,
  `${['sk', '(ant|proj)'].join('-')}-[A-Za-z0-9_-]{20,}`,
  `${['xox', '[baprs]'].join('')}-[A-Za-z0-9-]{10,}`,
];
const HARDCODED_SECRET = new RegExp(`^(${SECRET_FORMATS.join('|')})$|^-----BEGIN [A-Z ]*PRIVATE KEY-----`);

const asyncEffects = (call: CallExpression, callee: string): Fact[] =>
  isEffect(callee) && inlineCallback(call)?.isAsync() ? [factAt('async-use-effect', call, 'useEffect(async () => …)')] : [];

/** `parse(text)` dentro de un try, o `load().catch(…)`: el fallo lo atiende quien llama. */
function isHandledHere(call: Node): boolean {
  if (isGuardedByCatch(call)) return true;
  return call.getAncestors().some((ancestor) => Node.isPropertyAccessExpression(ancestor) && ancestor.getName() === 'catch' && Node.isCallExpression(ancestor.getParent()));
}

/** Función interna de este archivo a la que solo se llama con el error atendido. */
function isGuardedByCallers(call: CallExpression): boolean {
  const fn = enclosingFunction(call);
  const name = fn && functionName(fn);
  if (!fn || !name || name === 'constructor') return false;
  const holder = Node.isFunctionDeclaration(fn) || Node.isMethodDeclaration(fn) ? fn : fn.getParentIfKind(SyntaxKind.VariableDeclaration);
  const isPrivate = Node.isMethodDeclaration(holder) ? holder.getScope() === 'private'
    : !!holder && !(Node.isFunctionDeclaration(holder) ? holder : holder.getVariableStatement())?.isExported();
  const callers = nodesOf(call.getSourceFile(), SyntaxKind.CallExpression).filter((other) => new RegExp(`(^|this\\.)${name.replace(/\W/g, '')}$`).test(other.getExpression().getText()));
  return isPrivate && callers.length > 0 && callers.every(isHandledHere);
}

/** JSON.parse(JSON.stringify(x)) clona un valor propio: no hay texto externo que pueda venir corrupto. */
function unguardedParses(call: CallExpression, callee: string): Fact[] {
  if (callee !== 'JSON.parse') return [];
  const isClone = /^JSON\.stringify\(/.test(call.getArguments()[0]?.getText() ?? '');
  return isClone || isHandledHere(call) || isGuardedByCallers(call) ? [] : [factAt('unsafe-json-parse', call, 'JSON.parse()')];
}

/** Un arreglo recién creado: `[...items]`, `items.slice()`, `Array.from()`, o cualquiera de ellos ya ordenado. */
function createsArray(value: Node | undefined): boolean {
  // Lo que se acaba de pedir con await tampoco lo comparte nadie.
  if (!Node.isCallExpression(value)) return Node.isArrayLiteralExpression(value) || Node.isAwaitExpression(value);
  const callee = value.getExpression();
  if (Node.isPropertyAccessExpression(callee) && ['sort', 'reverse'].includes(callee.getName())) return createsArray(callee.getExpression());
  return /\.(slice|filter|map|concat|flatMap|toSorted|toReversed)$|^Array\.from$|^Object\.(keys|values|entries)$/.test(callee.getText());
}

/** Copia propia: `const copy = [...items]`. */
const isFreshArray = (node: Node): boolean =>
  definitionsOf(node).some((definition) => Node.isVariableDeclaration(definition) && createsArray(definition.getInitializer()));

/** Empieza vacío y se llena en la misma función: `new Map()`, `{}`, `[]`. */
function startsEmpty(value: Node | undefined): boolean {
  if (Node.isObjectLiteralExpression(value)) return value.getProperties().length === 0;
  if (Node.isArrayLiteralExpression(value)) return value.getElements().length === 0;
  if (Node.isCallExpression(value) && /\.reduce$/.test(value.getExpression().getText())) return startsEmpty(value.getArguments()[1]);
  if (Node.isAsExpression(value)) return startsEmpty(value.getExpression());
  return Node.isNewExpression(value) && value.getArguments().length === 0;
}

const MAX_STEPS = 6;

/** Grupos que arma la propia función (`map.get(key).items`, o cada uno al recorrerlos): nadie más los tiene todavía. */
function isBuiltHere(node: Node | undefined, steps = 0): boolean {
  if (!node || steps > MAX_STEPS) return false;
  const next = (value: Node | undefined): boolean => isBuiltHere(value, steps + 1);
  if (Node.isPropertyAccessExpression(node) || Node.isElementAccessExpression(node) || Node.isNonNullExpression(node)) return next(node.getExpression());
  if (Node.isCallExpression(node)) return /^(Array\.from|Object\.(values|entries))$/.test(node.getExpression().getText()) ? next(node.getArguments()[0]) : next(node.getExpression());
  return definitionsOf(node).some((definition) => {
    const holder = Node.isBindingElement(definition) ? definition.getFirstAncestor((ancestor) => Node.isParameterDeclaration(ancestor) || Node.isVariableDeclaration(ancestor)) : definition;
    if (Node.isParameterDeclaration(holder)) {
      const loop = holder.getParent().getParent();
      return Node.isCallExpression(loop) && Node.isPropertyAccessExpression(loop.getExpression()) && next(loop.getExpression());
    }
    if (!Node.isVariableDeclaration(holder) || !enclosingFunction(holder)) return false;
    const loop = holder.getParent()?.getParent();
    return Node.isForOfStatement(loop) ? next(loop.getExpression()) : startsEmpty(holder.getInitializer());
  });
}

/** Mutación in-place con .sort() / .reverse() sobre estado o props. */
function inPlaceMutations(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee) || !['sort', 'reverse'].includes(callee.getName())) return [];
  const target = callee.getExpression();
  const isShared = (Node.isIdentifier(target) || Node.isPropertyAccessExpression(target)) && !isFreshArray(target) && !isFixedList(target) && !isBuiltHere(target);
  return isShared ? [factAt('state-mutation', call, shorten(`${target.getText()}.${callee.getName()}()`))] : [];
}

/** Tokens o credenciales guardados en AsyncStorage sin cifrar. */
function plainTokens(call: CallExpression, callee: string): Fact[] {
  const key = callee === 'AsyncStorage.setItem' ? call.getArguments()[0]?.getText() ?? '' : '';
  return SENSITIVE_KEY.test(key) ? [factAt('insecure-token-storage', call, shorten(key))] : [];
}

/** Cerrar, soltar o borrar algo que ya no se usa: si falla, no hay nada que contarle a nadie. */
const TIDIES_UP = /(^|\.)\??\.?(cancel\w*|close|return|abort|unlink\w*|rm(Sync|dir\w*)?|remove\w*|delete\w*|del|destroy|release\w*|disconnect|unsubscribe|dispose|stop|clear\w*|hide\w*)$/;

const isTidying = (node: Node | undefined): boolean => {
  const value = Node.isAwaitExpression(node) ? node.getExpression() : node;
  return Node.isCallExpression(value) && TIDIES_UP.test(value.getExpression().getText());
};

/** Bloques catch sin código ni explicación: el error desaparece. */
function silentCatches(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.CatchClause).filter((clause) => {
    const isEmpty = /^\{\s*\}$/.test(clause.getBlock().getText());
    const attempted = clause.getParentIfKind(SyntaxKind.TryStatement)?.getTryBlock().getStatements() ?? [];
    return isEmpty && !attempted.every((statement) => Node.isExpressionStatement(statement) && isTidying(statement.getExpression()));
  }).map((clause) => factAt('silent-catch', clause, 'catch {}'));
}

/** `.catch(() => {})`: lo mismo que un catch vacío, pero en una promesa. */
function silentRejections(call: CallExpression, callee: string): Fact[] {
  const access = call.getExpression();
  if (!callee.endsWith('.catch') || !isEmptyFunction(call.getArguments()[0]) || !Node.isPropertyAccessExpression(access)) return [];
  return isTidying(access.getExpression()) ? [] : [factAt('silent-catch', call, '.catch(() => {})')];
}

/** `example: 'eyJ…'` en la documentación de una API enseña la forma del token; una clave de servicio ahí sí sería un descuido. */
const isDocumentedToken = (literal: Node): boolean =>
  /^['"`]eyJ/.test(literal.getText()) && /^examples?$/.test(literal.getParentIfKind(SyntaxKind.PropertyAssignment)?.getName() ?? '');

/** URLs http:// sin SSL (bloqueadas por iOS ATS / Android 9+) y credenciales en duro. */
function riskyLiterals(sf: SourceFile): Fact[] {
  const literals = [...nodesOf(sf, SyntaxKind.StringLiteral), ...nodesOf(sf, SyntaxKind.NoSubstitutionTemplateLiteral)];
  return literals.flatMap((literal) => {
    const value = literal.getLiteralValue();
    if (CLEARTEXT_URL.test(value)) return [factAt('cleartext-http', literal, shorten(value))];
    if (HARDCODED_SECRET.test(value)) return isDocumentedToken(literal) ? [] : [factAt('hardcoded-secret', literal, `${value.slice(0, 12)}…`)];
    const secret = writtenSecret(literal, value);
    return secret ? [factAt('hardcoded-secret', literal, secret.label, secret.confidence)] : [];
  });
}

/** Seguridad en tiempo de ejecución y prevención de crashes. */
export const runtimeSafetyFacts = (sf: SourceFile): Fact[] => [
  ...checkCalls(sf, [asyncEffects, unguardedParses, inPlaceMutations, plainTokens, silentRejections]),
  ...silentCatches(sf),
  ...fetchResponseFacts(sf),
  ...stuckLoadingFacts(sf),
  ...riskyLiterals(sf),
  ...checkCalls(sf, [effectRaces]),
];
