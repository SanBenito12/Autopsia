import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { enclosingFunction, Fact, forEachOwn, FunctionNode, isFunctionNode, isHookName, isReactScope, nodesOf } from './ast';
import { functionsBehind } from './callees';

/** El segundo binding de useState/useReducer puede tener cualquier nombre. */
export function isDispatcher(call: CallExpression): boolean {
  const callee = call.getExpression();
  if (!Node.isIdentifier(callee)) return false;
  const binding = callee.getSymbol()?.getValueDeclaration();
  if (!Node.isBindingElement(binding)) return false;
  const pattern = binding.getParent();
  if (!Node.isArrayBindingPattern(pattern) || pattern.getElements()[1] !== binding) return false;
  const declaration = pattern.getParent();
  const init = Node.isVariableDeclaration(declaration) ? declaration.getInitializer() : undefined;
  return Node.isCallExpression(init) && /^(React\.)?use(State|Reducer)$/.test(init.getExpression().getText());
}

function hookName(call: CallExpression): string | undefined {
  const callee = call.getExpression();
  const name = Node.isIdentifier(callee) ? callee.getText()
    : Node.isPropertyAccessExpression(callee) && callee.getExpression().getText() === 'React' ? callee.getName() : undefined;
  return isHookName(name) ? name : undefined;
}

/** ¿La función llama a algún hook, con este nombre u otro? */
function usesHooks(fn: FunctionNode): boolean {
  return fn.getDescendantsOfKind(SyntaxKind.CallExpression).some((call) => hookName(call) !== undefined || /(^|\.)use$/.test(call.getExpression().getText()));
}

/** `usePasswordLogin()` puede ser «usar la contraseña»: si se ve por dentro y no llama a hooks, no es uno. */
function isOnlyNamedLikeHook(call: CallExpression): boolean {
  const functions = functionsBehind(call.getExpression());
  return !!functions && !functions.some(usesHooks);
}

const isLoop = (node: Node): boolean =>
  Node.isForStatement(node) || Node.isForOfStatement(node) || Node.isForInStatement(node) ||
  Node.isWhileStatement(node) || Node.isDoStatement(node);

const isShortCircuit = (node: Node): boolean =>
  Node.isBinaryExpression(node) && ['&&', '||', '??'].includes(node.getOperatorToken().getText());

/** ¿`parent` decide si `child` llega a ejecutarse? La condición en sí siempre se evalúa. */
function gates(parent: Node, child: Node): boolean {
  if (Node.isIfStatement(parent)) return parent.getExpression() !== child;
  if (Node.isConditionalExpression(parent)) return parent.getCondition() !== child;
  if (Node.isBinaryExpression(parent)) return isShortCircuit(parent) && parent.getRight() === child;
  return Node.isCaseClause(parent) || Node.isDefaultClause(parent) || isLoop(parent);
}

/** ¿El nodo solo se ejecuta en algunos renders? */
function isConditional(node: Node, boundary: Node): boolean {
  for (let child = node, parent = node.getParent(); parent && child !== boundary; child = parent, parent = parent.getParent()) {
    if (gates(parent, child)) return true;
  }
  return false;
}

/** Fin del primer return: un hook dentro de él (`return useMemo(…)`) sí es válido. */
function firstReturnEnd(fn: FunctionNode): number {
  let position = Infinity;
  forEachOwn(fn, (node) => {
    if (Node.isReturnStatement(node)) position = Math.min(position, node.getEnd());
  });
  return position;
}

/** Hooks tras un return, dentro de condiciones, bucles o callbacks (Rules of Hooks). */
function misplacedHooks(sf: SourceFile): Fact[] {
  const facts: Fact[] = [];
  for (const call of nodesOf(sf, SyntaxKind.CallExpression)) {
    const name = hookName(call);
    const fn = name ? enclosingFunction(call) : undefined;
    if (!name || !fn) continue;
    const isBroken = isReactScope(fn)
      ? isConditional(call, fn) || firstReturnEnd(fn) < call.getStart()
      : fn.getAncestors().some((ancestor) => isFunctionNode(ancestor) && isReactScope(ancestor));
    if (isBroken && !isOnlyNamedLikeHook(call)) facts.push({ kind: 'conditional-hook', line: call.getStartLineNumber(), params: { p0: name } });
  }
  return facts;
}

/** useEffect sin arreglo de dependencias que cambia estado: render → efecto → render… */
function endlessEffects(sf: SourceFile): Fact[] {
  const facts: Fact[] = [];
  for (const call of nodesOf(sf, SyntaxKind.CallExpression)) {
    if (!/^(React\.)?use(Layout)?Effect$/.test(call.getExpression().getText()) || call.getArguments().length !== 1) continue;
    const effect = call.getArguments()[0];
    if (!isFunctionNode(effect)) continue;
    const firstReturn = firstReturnEnd(effect);
    const setter = effect.getDescendantsOfKind(SyntaxKind.CallExpression).find(candidate =>
      enclosingFunction(candidate) === effect && candidate.getStart() < firstReturn &&
      !isConditional(candidate, effect) && isDispatcher(candidate));
    if (setter) facts.push({ kind: 'endless-effect', line: call.getStartLineNumber(), params: { p0: setter.getExpression().getText() } });
  }
  return facts;
}

export const reactHookFacts = (sf: SourceFile): Fact[] => [...misplacedHooks(sf), ...endlessEffects(sf)];
