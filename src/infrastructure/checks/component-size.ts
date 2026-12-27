import { Node, SourceFile, SyntaxKind } from 'ts-morph';
import { QualityLimits } from '../../domain/types';
import { containsJsx, Fact, mayContainJsx, nodesOf } from './ast';

interface Candidate {
  name: string;
  fn: Node;
  statement: Node;
}

/** Función que guarda una variable, también dentro de memo(…), React.memo(…) o forwardRef(…). */
function storedFunction(initializer: Node | undefined): Node | undefined {
  const isWrapped = Node.isCallExpression(initializer) && /(^|\.)(memo|forwardRef)$/.test(initializer.getExpression().getText());
  const value = isWrapped ? initializer.getArguments()[0] : initializer;
  return Node.isArrowFunction(value) || Node.isFunctionExpression(value) ? value : undefined;
}

function candidatesOf(sf: SourceFile): Candidate[] {
  const declared = nodesOf(sf, SyntaxKind.FunctionDeclaration).map((fn) => ({ name: fn.getName() ?? '', fn, statement: fn }));
  const stored = nodesOf(sf, SyntaxKind.VariableDeclaration).flatMap((declaration) => {
    const fn = storedFunction(declaration.getInitializer());
    return fn ? [{ name: declaration.getName(), fn, statement: declaration.getVariableStatement() ?? declaration }] : [];
  });
  return [...declared, ...stored];
}

/** Componentes (Mayúscula y JSX) y hooks (useX) que superan el límite de líneas. */
export function componentSizeFacts(sf: SourceFile, limits: Required<QualityLimits>): Fact[] {
  const hasJsx = mayContainJsx(sf);
  return candidatesOf(sf).flatMap(({ name, fn, statement }): Fact[] => {
    const lines = fn.getEndLineNumber() - fn.getStartLineNumber() + 1;
    const report = (kind: Fact['kind'], limit: number): Fact[] =>
      lines > limit ? [{ kind, line: statement.getStartLineNumber(), params: { p0: name, p1: lines, p2: limit } }] : [];
    if (/^use[A-Z0-9]/.test(name)) return report('hook-size', limits.hookLines);
    return hasJsx && /^[A-Z]/.test(name) && containsJsx(fn) ? report('component-size', limits.componentLines) : [];
  });
}
