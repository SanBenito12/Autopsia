import { ArrayLiteralExpression, CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { enclosingFunction, Fact, inlineCallback, nodesOf } from './ast';
import { stateChangedBy } from './react-hooks';

/** Métodos que solo transforman el valor que ya se tiene. */
const PURE_METHODS = new Set([
  'at', 'concat', 'every', 'filter', 'find', 'flat', 'flatMap', 'includes', 'join', 'map', 'padStart', 'reduce', 'replace',
  'slice', 'some', 'split', 'startsWith', 'toFixed', 'toLowerCase', 'toString', 'toUpperCase', 'trim',
]);

function isPureCall(call: CallExpression): boolean {
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) && PURE_METHODS.has(callee.getName());
}

const isImpure = (node: Node): boolean =>
  Node.isAwaitExpression(node) || Node.isNewExpression(node) || (Node.isCallExpression(node) && !isPureCall(node));

/** Las llamadas del efecto, si es que no hace nada más. */
function onlyCalls(effect: CallExpression): CallExpression[] | undefined {
  const body = inlineCallback(effect)?.getBody();
  const statements = Node.isBlock(body) ? body.getStatements() : [body];
  const calls = statements.map((statement) => Node.isExpressionStatement(statement) ? statement.getExpression() : statement);
  return calls.length > 0 && calls.every(Node.isCallExpression) ? calls : undefined;
}

/** ¿El valor sale por completo de las dependencias del efecto? */
function comesFromDependencies(value: Node | undefined, dependencies: ArrayLiteralExpression): boolean {
  if (!value || Node.isArrowFunction(value) || Node.isFunctionExpression(value)) return false;
  if ([value, ...value.getDescendants()].some(isImpure)) return false;
  const text = new Set(dependencies.getElements().map((element) => element.getText()));
  return [value, ...value.getDescendants()].some((node) => text.has(node.getText()));
}

/** `setTotal(total + 1)` parte de lo que ya había: no es un valor que se pueda calcular al pintar. */
function dependsOnItself(call: CallExpression): boolean {
  const state = stateChangedBy(call);
  const value = call.getArguments()[0];
  if (state === undefined || !value) return true;
  return [value, ...value.getDescendantsOfKind(SyntaxKind.Identifier)].some((node) => {
    const parent = node.getParent();
    const isMember = node !== value && Node.isPropertyAccessExpression(parent) && parent.getNameNode() === node; // el `open` de `item.open`
    return !isMember && node.getText() === state;
  });
}

/** Si algo más cambia ese estado (un input, un botón), ya no es un valor calculado. */
function isOnlyWriter(call: CallExpression): boolean {
  const name = call.getExpression().getText();
  const component = enclosingFunction(call)?.getFirstAncestor((node) => Node.isFunctionLikeDeclaration(node));
  const mentions = component?.getDescendantsOfKind(SyntaxKind.Identifier).filter((id) => id.getText() === name) ?? [];
  return mentions.length === 2;
}

/**
 * `useEffect(() => setTotal(items.length), [items])`: el estado se puede calcular
 * al renderizar. El efecto pinta primero el valor viejo y obliga a otro render.
 */
export function derivedStateFacts(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((effect) => {
    const dependencies = effect.getArguments()[1];
    if (!/^(React\.)?use(Layout)?Effect$/.test(effect.getExpression().getText()) || !Node.isArrayLiteralExpression(dependencies)) return [];
    const calls = onlyCalls(effect) ?? [];
    const isDerived = calls.length > 0 && calls.every((call) =>
      !dependsOnItself(call) && comesFromDependencies(call.getArguments()[0], dependencies) && isOnlyWriter(call));
    if (!isDerived) return [];
    return [{ kind: 'derived-state', line: effect.getStartLineNumber(), params: { p0: calls[0].getExpression().getText() } }];
  });
}
