import { CallExpression, Expression, Node, SourceFile, SyntaxKind, Type } from 'ts-morph';
import { Confidence } from '../../domain/types';
import { Fact, forEachOwn, FunctionNode, inDocumentOrder, isFunctionNode, isJsx, isPromise, mayContainJsx, nodesOf, shorten } from './ast';
import { functionsBehind, unwrap } from './callees';
import { isFixedList } from './fixed-list';
import { isLostQuery } from './lost-query';
import { neverRejects } from './rejection';

type Emit = (kind: Fact['kind'], node: Node, name?: string, confidence?: Confidence) => void;

/** Iteradores que ignoran la promesa que devuelve el callback. */
const SYNC_ITERATORS = new Set(['forEach', 'filter', 'some', 'every', 'find', 'findIndex', 'sort']);
const ARRAY_MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'fill', 'copyWithin']);
/** Propiedades que distinguen una fila de otra mejor que su posición. */
const IDENTITY = /^(_?id|key|uuid|guid|slug|code)$|I[dD]$|^id[A-Z]/;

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
    if (/^(['"`][^$]*['"`]|\d+)$/.test(value ?? '')) emit('repeated-key', key, value);
    else if (!isStable && isIndexKey(value, index)) emit('index-key', key, index);
  } else if (!attributes.some((a) => Node.isJsxSpreadAttribute(a))) {
    emit('missing-key', jsx, opening.getTagNameNode().getText());
  }
}

/** Casillas de un código, párrafos o colores: sin un identificador no hay una key mejor que la posición. */
function hasIdentity(callback: FunctionNode): boolean {
  const type = callback.getParameters()[0]?.getType();
  if (!type) return false;
  return type.isAny() || type.isUnknown() || type.getProperties().some((property) => IDENTITY.test(property.getName()));
}

function checkKeys(call: CallExpression, emit: Emit): void {
  const callee = call.getExpression();
  const callback = call.getArguments()[0];
  if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== 'map' || !callback || !isFunctionNode(callback)) return;
  const list = callee.getExpression();
  if (/(^|\.)Children$/.test(list.getText())) return; // React.Children.map asigna las keys
  const isStable = isFixedList(list) || /^(Array\b|\[\.\.\.(new )?Array)/.test(list.getText()) || !hasIdentity(callback);
  const index = callback.getParameters()[1]?.getName();
  for (const jsx of returnedJsx(callback)) checkElementKey(jsx, index, isStable, emit);
}

/** `number | undefined`, pero no un hueco para componentes: `ReactNode` también admite números y casi nunca los recibe. */
function isPlainNumber(type: Type): boolean {
  const parts = type.isUnion() ? type.getUnionTypes() : [type];
  return parts.some((part) => part.isNumber()) && !parts.some((part) => part.isObject() || part.isString());
}

/** `{items.length && <X/>}` pinta un 0 en web y rompe la app en React Native. */
function checkLeakedRender(expression: Node, emit: Emit): void {
  if (!Node.isBinaryExpression(expression) || expression.getOperatorToken().getText() !== '&&') return;
  const container = expression.getParent();
  const isChild = Node.isJsxExpression(container) && !Node.isJsxAttribute(container.getParent());
  if (!isChild || !isJsx(unwrap(expression.getRight()))) return;
  let left: Expression = expression.getLeft();
  while (Node.isBinaryExpression(left) && left.getOperatorToken().getText() === '&&') left = left.getRight();
  if (isPlainNumber(left.getType()) || /^[^!].*\.length$/s.test(left.getText())) emit('leaked-render', expression, shorten(left.getText()));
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

/**
 * La librería entrega el resultado de otra forma: por un callback
 * (`launchCamera(options, (response) => …)`) o a veces sin promesa (`Promise<void> | void`).
 */
function deliversElsewhere(call: CallExpression): boolean {
  if (call.getReturnType().getUnionTypes().some((part) => part.isVoid() || part.isUndefined())) return true;
  const last = call.getArguments().at(-1);
  const callee = call.getExpression();
  const isChain = Node.isPropertyAccessExpression(callee) && /^(then|finally)$/.test(callee.getName());
  return !isChain && call.getArguments().length > 1 && !!last && last.getType().getCallSignatures().length > 0 && functionsBehind(callee) === undefined;
}

/** Promesa lanzada sin await, catch ni void: si falla, el error desaparece. */
function checkFloatingPromise(call: CallExpression, emit: Emit): void {
  const statement = call.getParent();
  if ((Node.isExpressionStatement(statement) || Node.isVoidExpression(statement)) && isLostQuery(call)) {
    emit('lost-query', call, shorten(call.getExpression().getText()));
    return;
  }
  // `bootstrap();` suelto en un archivo: si falla, Node muestra el error y cierra el proceso.
  if (!Node.isExpressionStatement(statement) || Node.isSourceFile(statement.getParent()) || !isPromise(call)) return;
  if (deliversElsewhere(call) || neverRejects(call)) return;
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
  if (SYNC_ITERATORS.has(callee.getName()) && isAsync) {
    // Una promesa siempre cuenta como verdadera: filter, some o find dan una respuesta equivocada.
    emit('async-iterator', call, callee.getName(), callee.getName() === 'forEach' ? 'probable' : 'confirmed');
  }
  if (ARRAY_MUTATORS.has(callee.getName()) && isStateVariable(rootOf(callee.getExpression()))) {
    emit('mutated-state', call, shorten(callee.getText()));
  }
}

/** Errores de lógica que compilan sin problema y fallan en manos del usuario. */
export function bugRiskFacts(sf: SourceFile, isReact: boolean): Fact[] {
  const facts: Fact[] = [];
  const emit: Emit = (kind, node, name, confidence) => {
    facts.push({ kind, line: node.getStartLineNumber(), params: name === undefined ? {} : { p0: name }, ...(confidence && { confidence }) });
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
