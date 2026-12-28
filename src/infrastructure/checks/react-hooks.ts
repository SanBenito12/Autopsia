import { ArrayBindingPattern, CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { enclosingFunction, Fact, forEachOwn, FunctionNode, isFunctionNode, isHookName, isReactScope, nodesOf } from './ast';
import { functionsBehind, unwrap } from './callees';

/** `[count, setCount]` cuando la llamada es a `setCount`. El segundo binding de useState/useReducer puede tener cualquier nombre. */
function statePattern(call: CallExpression): ArrayBindingPattern | undefined {
  const callee = call.getExpression();
  const binding = Node.isIdentifier(callee) ? callee.getSymbol()?.getValueDeclaration() : undefined;
  const pattern = Node.isBindingElement(binding) ? binding.getParent() : undefined;
  if (!Node.isArrayBindingPattern(pattern) || pattern.getElements()[1] !== binding) return undefined;
  const declaration = pattern.getParent();
  const init = Node.isVariableDeclaration(declaration) ? declaration.getInitializer() : undefined;
  return Node.isCallExpression(init) && /^(React\.)?use(State|Reducer)$/.test(init.getExpression().getText()) ? pattern : undefined;
}

const isDispatcher = (call: CallExpression): boolean => statePattern(call) !== undefined;

/** Estado que cambia esta llamada: `count` en `setCount(1)`. */
export function stateChangedBy(call: CallExpression): string | undefined {
  const [state] = statePattern(call)?.getElements() ?? [];
  return Node.isBindingElement(state) ? state.getName() : undefined;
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

/** `count + 1`, `!open`, `[...items]`: el valor nuevo nunca es igual al que ya había. */
function alwaysDiffers(node: Node | undefined, state: string): boolean {
  const value = unwrap(node);
  const isState = (part: Node | undefined): boolean => part?.getText() === state;
  if (Node.isArrowFunction(value)) return alwaysDiffers(value.getBody(), value.getParameters()[0]?.getName() ?? state);
  if (Node.isPrefixUnaryExpression(value)) return value.getText() === `!${state}`;
  if (Node.isBinaryExpression(value)) {
    const parts = [value.getLeft(), value.getRight()];
    return /^[+-]$/.test(value.getOperatorToken().getText()) && parts.some(isState) && parts.some((part) => Node.isNumericLiteral(part) && part.getLiteralValue() !== 0);
  }
  return Node.isArrayLiteralExpression(value) || Node.isObjectLiteralExpression(value);
}

/** Cambios de estado que el efecto hace siempre que corre. */
function unconditionalSetters(effect: FunctionNode): CallExpression[] {
  const firstReturn = firstReturnEnd(effect);
  return effect.getDescendantsOfKind(SyntaxKind.CallExpression).filter((candidate) =>
    enclosingFunction(candidate) === effect && candidate.getStart() < firstReturn && !isConditional(candidate, effect) && isDispatcher(candidate));
}

/** Un efecto que cambia el estado que lo activa: render → efecto → render… */
function endlessEffects(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call): Fact[] => {
    const [effect, dependencies] = call.getArguments();
    if (!/^(React\.)?use(Layout)?Effect$/.test(call.getExpression().getText()) || !effect || !isFunctionNode(effect)) return [];
    const report = (kind: Fact['kind'], setter: CallExpression | undefined): Fact[] =>
      setter ? [{ kind, line: call.getStartLineNumber(), params: { p0: setter.getExpression().getText() } }] : [];
    if (!dependencies) return report('endless-effect', unconditionalSetters(effect)[0]);
    if (!Node.isArrayLiteralExpression(dependencies)) return [];
    const watched = new Set(dependencies.getElements().map((element) => element.getText()));
    return report('looping-effect', unconditionalSetters(effect).find((setter) => {
      const state = stateChangedBy(setter);
      return !!state && watched.has(state) && alwaysDiffers(setter.getArguments()[0], state);
    }));
  });
}

export const reactHookFacts = (sf: SourceFile): Fact[] => [...misplacedHooks(sf), ...endlessEffects(sf)];
