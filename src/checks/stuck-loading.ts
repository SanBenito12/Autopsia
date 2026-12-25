import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { enclosingFunction, Fact, forEachOwn, FunctionNode, isGuardedByCatch } from './ast';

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

/** setLoading(true) seguido de un await que, si falla, deja la pantalla cargando para siempre. */
export function stuckLoadingFacts(sf: SourceFile): Fact[] {
  const facts: Fact[] = [];
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const setter = call.getExpression().getText();
    if (!LOADING_SETTER.test(setter) || call.getArguments()[0]?.getText() !== 'true') continue;
    const fn: FunctionNode | undefined = enclosingFunction(call);
    if (!fn) continue;
    const awaits: Node[] = [];
    const resets: Node[] = [];
    forEachOwn(fn, (node) => {
      if (Node.isAwaitExpression(node) && node.getStart() > call.getEnd()) awaits.push(node);
      if (isSetterCall(node, setter, 'false')) resets.push(node);
    });
    if (awaits.length === 0 || resets.some((reset) => survivesErrors(reset, awaits))) continue;
    // Sin ningún reset ni try en la función, puede apagarse en otro sitio: no se afirma nada.
    if (resets.length === 0 && !call.getFirstAncestorByKind(SyntaxKind.TryStatement)) continue;
    facts.push({ kind: 'stuck-loading', line: call.getStartLineNumber(), params: { p0: setter } });
  }
  return facts;
}
