import { CallExpression, Expression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { Fact, forEachOwn, FunctionNode, inDocumentOrder, isFunctionNode, isGuardedByCatch, isJsx, mayContainJsx, nodesOf, shorten } from './ast';
import { isFixedList } from './fixed-list';

type Emit = (kind: Fact['kind'], node: Node, name?: string) => void;

/** Iteradores que ignoran la promesa que devuelve el callback. */
const SYNC_ITERATORS = new Set(['forEach', 'filter', 'some', 'every', 'find', 'findIndex', 'sort']);
const ARRAY_MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'fill', 'copyWithin']);
/** Llamadas de TanStack Query que gestionan sus errores en el estado de la query. */
const SELF_CONTAINED = new Set(['invalidateQueries', 'refetch', 'prefetchQuery', 'cancelQueries', 'refetchQueries']);

function unwrap(node: Node | undefined): Node | undefined {
  return Node.isParenthesizedExpression(node) || Node.isAsExpression(node) ? unwrap(node.getExpression()) : node;
}

/** JSX que devuelve el callback de un .map(), directo, en ternario o con return. */
function returnedJsx(callback: FunctionNode): Node[] {
  const expand = (node: Node | undefined): Node[] => {
    const value = unwrap(node);
    if (Node.isConditionalExpression(value)) return [...expand(value.getWhenTrue()), ...expand(value.getWhenFalse())];
    if (Node.isBinaryExpression(value)) return expand(value.getRight());
    return value && isJsx(value) ? [value] : [];
  };
  const body = callback.getBody();
  if (body && !Node.isBlock(body)) return expand(body);
  const found: Node[] = [];
  forEachOwn(callback, (node) => {
    if (Node.isReturnStatement(node)) found.push(...expand(node.getExpression()));
  });
  return found;
}

/** ¿La key es solo la posición en la lista? */
function isIndexKey(value: string | undefined, index: string | undefined): boolean {
  return !!index && [index, `String(${index})`, `${index}.toString()`, `\`\${${index}}\``].includes(value ?? '');
}

function checkElementKey(jsx: Node, index: string | undefined, isStable: boolean, emit: Emit): void {
  const opening = Node.isJsxElement(jsx) ? jsx.getOpeningElement() : jsx;
  if (!Node.isJsxOpeningElement(opening) && !Node.isJsxSelfClosingElement(opening)) {
    emit('missing-key', jsx, '<>');
    return;
  }
  const attributes = opening.getAttributes();
  const key = attributes.filter(Node.isJsxAttribute).find((a) => a.getNameNode().getText() === 'key');
  if (key) {
    const value = key.getInitializer()?.getText().replace(/^\{\s*|\s*\}$/g, '');
    if (!isStable && isIndexKey(value, index)) emit('index-key', key, index);
  } else if (!attributes.some((a) => Node.isJsxSpreadAttribute(a))) {
    emit('missing-key', jsx, opening.getTagNameNode().getText());
  }
}

function checkKeys(call: CallExpression, emit: Emit): void {
  const callee = call.getExpression();
  const callback = call.getArguments()[0];
  if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== 'map' || !callback || !isFunctionNode(callback)) return;
  const list = callee.getExpression();
  if (/(^|\.)Children$/.test(list.getText())) return; // React.Children.map asigna las keys
  const isStable = isFixedList(list) || /^(Array\b|\[\.\.\.(new )?Array)/.test(list.getText());
  const index = callback.getParameters()[1]?.getName();
  for (const jsx of returnedJsx(callback)) checkElementKey(jsx, index, isStable, emit);
}

/** `{items.length && <X/>}` pinta un 0 en web y rompe la app en React Native. */
function checkLeakedRender(expression: Node, emit: Emit): void {
  if (!Node.isBinaryExpression(expression) || expression.getOperatorToken().getText() !== '&&') return;
  const container = expression.getParent();
  const isChild = Node.isJsxExpression(container) && !Node.isJsxAttribute(container.getParent());
  if (!isChild || !isJsx(unwrap(expression.getRight()))) return;
  let left: Expression = expression.getLeft();
  while (Node.isBinaryExpression(left) && left.getOperatorToken().getText() === '&&') left = left.getRight();
  const type = left.getType();
  const isNumber = type.isNumber() || type.getUnionTypes().some((part) => part.isNumber());
  if (isNumber || /^[^!].*\.length$/s.test(left.getText())) emit('leaked-render', expression, shorten(left.getText()));
}

/** Función async cuyos await están todos en try/catch: nadie necesita atrapar su promesa. */
function handlesOwnErrors(call: CallExpression): boolean {
  const callee = call.getExpression();
  const symbol = (Node.isPropertyAccessExpression(callee) ? callee.getNameNode() : callee).getSymbol();
  const declaration = (symbol?.getAliasedSymbol() ?? symbol)?.getValueDeclaration();
  let target: Node | undefined = Node.isVariableDeclaration(declaration) ? declaration.getInitializer() : declaration;
  if (Node.isCallExpression(target)) target = target.getArguments()[0]; // useCallback(async () => …)
  if (!target || !isFunctionNode(target) || Node.isConstructorDeclaration(target)) return false;
  const fn = target;
  if (!('isAsync' in fn) || !fn.isAsync()) return false;
  let isSafe = true;
  forEachOwn(fn, (node) => {
    if ((Node.isAwaitExpression(node) || Node.isThrowStatement(node)) && !isGuardedByCatch(node, fn)) isSafe = false;
  });
  return isSafe;
}

function isPromise(node: Node): boolean {
  const type = node.getType();
  return !type.isAny() && (type.getSymbol()?.getName() === 'Promise' || type.getUnionTypes().some((t) => t.getSymbol()?.getName() === 'Promise'));
}

/** (async () => { try { … } catch { … } })(): todos sus await están protegidos. */
function isGuardedInline(call: CallExpression): boolean {
  const inline = unwrap(call.getExpression());
  if (!inline || !isFunctionNode(inline)) return false;
  let isSafe = true;
  forEachOwn(inline, (node) => {
    if (Node.isAwaitExpression(node) && !isGuardedByCatch(node, inline)) isSafe = false;
  });
  return isSafe;
}

function handlesRejection(call: CallExpression): boolean {
  const callee = call.getExpression();
  const method = Node.isPropertyAccessExpression(callee) ? callee.getName() : '';
  return method === 'catch' || SELF_CONTAINED.has(method) || /\.catch\(/.test(callee.getText()) ||
    (method === 'then' && call.getArguments().length > 1);
}

/** Nombre de la llamada que originó la promesa, aunque siga una cadena de .then(). */
function promiseOrigin(call: CallExpression): string {
  const callee = call.getExpression();
  const isChained = Node.isPropertyAccessExpression(callee) && /^(then|finally)$/.test(callee.getName());
  const source = isChained ? callee.getExpression() : undefined;
  if (Node.isCallExpression(source)) return promiseOrigin(source);
  const target = unwrap(callee);
  return target && isFunctionNode(target) ? 'async () => …' : shorten(callee.getText());
}

/** Promesa lanzada sin await, catch ni void: si falla, el error desaparece. */
function checkFloatingPromise(call: CallExpression, emit: Emit): void {
  if (!Node.isExpressionStatement(call.getParent()) || handlesRejection(call)) return;
  if (!isPromise(call) || handlesOwnErrors(call) || isGuardedInline(call)) return;
  emit('floating-promise', call, promiseOrigin(call));
}

function isStateVariable(node: Node): boolean {
  if (!Node.isIdentifier(node)) return false;
  return (node.getSymbol()?.getDeclarations() ?? []).some((declaration) => {
    if (!Node.isBindingElement(declaration) || declaration.getChildIndex() !== 0) return false;
    const source = declaration.getParent().getParent();
    const init = Node.isVariableDeclaration(source) ? source.getInitializer() : undefined;
    return Node.isCallExpression(init) && /^(React\.)?useState$/.test(init.getExpression().getText());
  });
}

function rootOf(node: Node): Node {
  return Node.isPropertyAccessExpression(node) || Node.isElementAccessExpression(node) ? rootOf(node.getExpression()) : node;
}

function checkAssignment(node: Node, emit: Emit): void {
  if (!Node.isBinaryExpression(node) || !/^([-+*/]?=)$/.test(node.getOperatorToken().getText())) return;
  const left = node.getLeft();
  if (left !== rootOf(left) && isStateVariable(rootOf(left))) emit('mutated-state', node, shorten(left.getText()));
  const parent = node.getParent();
  const isCondition = (Node.isIfStatement(parent) || Node.isDoStatement(parent)) && parent.getExpression() === node;
  if (isCondition) emit('assignment-condition', node, shorten(node.getText()));
}

function checkCall(call: CallExpression, isReact: boolean, emit: Emit): void {
  const callee = call.getExpression();
  if (isReact) checkKeys(call, emit);
  checkFloatingPromise(call, emit);
  if (!Node.isPropertyAccessExpression(callee)) return;
  const callback = call.getArguments()[0];
  const isAsync = (Node.isArrowFunction(callback) || Node.isFunctionExpression(callback)) && callback.isAsync();
  if (SYNC_ITERATORS.has(callee.getName()) && isAsync) emit('async-iterator', call, callee.getName());
  if (ARRAY_MUTATORS.has(callee.getName()) && isStateVariable(rootOf(callee.getExpression()))) {
    emit('mutated-state', call, shorten(callee.getText()));
  }
}

/** Errores de lógica que compilan sin problema y fallan en manos del usuario. */
export function bugRiskFacts(sf: SourceFile, isReact: boolean): Fact[] {
  const facts: Fact[] = [];
  const emit: Emit = (kind, node, name) => {
    facts.push({ kind, line: node.getStartLineNumber(), params: name === undefined ? {} : { p0: name } });
  };
  const hasJsx = isReact && mayContainJsx(sf);
  const suspects = inDocumentOrder<Node>([
    ...nodesOf(sf, SyntaxKind.CallExpression), ...nodesOf(sf, SyntaxKind.NewExpression), ...nodesOf(sf, SyntaxKind.BinaryExpression),
  ]);
  for (const node of suspects) {
    if (Node.isCallExpression(node)) checkCall(node, hasJsx, emit);
    else if (Node.isNewExpression(node)) {
      const executor = node.getArguments()[0];
      const isAsync = (Node.isArrowFunction(executor) || Node.isFunctionExpression(executor)) && executor.isAsync();
      if (node.getExpression().getText() === 'Promise' && isAsync) emit('async-promise-executor', node);
    } else {
      if (hasJsx) checkLeakedRender(node, emit);
      checkAssignment(node, emit);
    }
  }
  return facts;
}
