import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { enclosingFunction, Fact, forEachOwn, FunctionNode, isGuardedByCatch, nodesOf } from './ast';
import { neverRejects } from './rejection';

const LOADING_SETTER = /^set(?:[A-Z]\w*)?(Loading|Submitting|Fetching|Processing|Refreshing|Saving)$/;

const isSetterCall = (node: Node, setter: string, value: string): node is CallExpression =>
  Node.isCallExpression(node) && node.getExpression().getText() === setter && node.getArguments()[0]?.getText() === value;

/** ¿El catch deja seguir la ejecución hasta el código posterior al try? */
function fallsThrough(node: Node): boolean {
  const statement = node.getFirstAncestor((a) => Node.isTryStatement(a) && a.getCatchClause() !== undefined);
  const block = Node.isTryStatement(statement) ? statement.getCatchClause()?.getBlock() : undefined;
  return !!block && !block.getStatements().some((s) => Node.isReturnStatement(s) || Node.isThrowStatement(s));
}

function survivesErrors(reset: Node, awaits: Node[]): boolean {
  if (reset.getFirstAncestorByKind(SyntaxKind.CatchClause)) return true;
  const isInFinally = reset.getAncestors().some((a) => Node.isTryStatement(a) && a.getFinallyBlock()?.containsRange(reset.getPos(), reset.getEnd()));
  if (isInFinally) return true;
  // Reset después del try/catch: sirve si todos los await previos están protegidos.
  return !isGuardedByCatch(reset) && awaits.every((a) => a.getEnd() < reset.getStart() && isGuardedByCatch(a) && fallsThrough(a));
}

/** Nombre de cada método de la cadena; un `then` con dos funciones también atiende el fallo. */
const chainStep = (call: CallExpression): string => {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee)) return '';
  return callee.getName() === 'then' && call.getArguments().length > 1 ? 'catch' : callee.getName();
};

/** `Promise.allSettled([…]).then(() => setLoading(false))`: lo que se espera no puede fallar. */
function isSafeChain(reset: Node, fn: FunctionNode): boolean {
  const then = reset.getAncestors().filter(Node.isCallExpression).find((call) => fn.containsRange(call.getPos(), call.getEnd()) && chainStep(call) === 'then');
  const callee = then?.getExpression();
  return Node.isPropertyAccessExpression(callee) && neverRejects(callee.getExpression());
}

/** `.then(() => setLoading(false))` sin catch ni finally en la cadena: solo se apaga si todo sale bien. */
function endsOnlyOnSuccess(fn: FunctionNode, setter: string): boolean {
  const resets = fn.getDescendantsOfKind(SyntaxKind.CallExpression).filter((node) => isSetterCall(node, setter, 'false'));
  return resets.length > 0 && resets.every((reset) => {
    const chain = reset.getAncestors().filter(Node.isCallExpression).filter((call) => fn.containsRange(call.getPos(), call.getEnd())).map(chainStep);
    return chain.includes('then') && !isSafeChain(reset, fn) && !chain.some((name) => name === 'catch' || name === 'finally') && !reset.getFirstAncestorByKind(SyntaxKind.CatchClause);
  });
}

/** setLoading(true) seguido de una espera que, si falla, deja la pantalla cargando para siempre. */
export function stuckLoadingFacts(sf: SourceFile): Fact[] {
  const facts: Fact[] = [];
  for (const call of nodesOf(sf, SyntaxKind.CallExpression)) {
    const setter = call.getExpression().getText();
    if (!LOADING_SETTER.test(setter) || call.getArguments()[0]?.getText() !== 'true') continue;
    const fn: FunctionNode | undefined = enclosingFunction(call);
    if (!fn) continue;
    const awaits: Node[] = [];
    const resets: Node[] = [];
    forEachOwn(fn, (node) => {
      if (Node.isAwaitExpression(node) && node.getStart() > call.getEnd() && !neverRejects(node)) awaits.push(node);
      if (isSetterCall(node, setter, 'false')) resets.push(node);
    });
    if (awaits.length === 0 && resets.length === 0 && endsOnlyOnSuccess(fn, setter)) facts.push({ kind: 'stuck-loading', line: call.getStartLineNumber(), params: { p0: setter } });
    if (awaits.length === 0 || resets.some((reset) => survivesErrors(reset, awaits))) continue;
    // Sin ningún reset ni try en la función, puede apagarse en otro sitio: no se afirma nada.
    if (resets.length === 0 && !call.getFirstAncestorByKind(SyntaxKind.TryStatement)) continue;
    facts.push({ kind: 'stuck-loading', line: call.getStartLineNumber(), params: { p0: setter } });
  }
  return facts;
}
