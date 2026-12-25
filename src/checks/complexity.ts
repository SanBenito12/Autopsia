import { Node, SyntaxKind } from 'ts-morph';
import { FunctionNode, isFunctionNode } from './ast';

const LOGICAL = new Set([SyntaxKind.AmpersandAmpersandToken, SyntaxKind.BarBarToken]);

/** Estructuras que añaden un nivel de anidamiento, además de su propio coste. */
const isNestingStructure = (node: Node): boolean =>
  Node.isIfStatement(node) || Node.isConditionalExpression(node) || Node.isSwitchStatement(node) ||
  Node.isForStatement(node) || Node.isForInStatement(node) || Node.isForOfStatement(node) ||
  Node.isWhileStatement(node) || Node.isDoStatement(node) || Node.isCatchClause(node);

function isElseIf(node: Node): boolean {
  const parent = node.getParent();
  return Node.isIfStatement(node) && Node.isIfStatement(parent) && parent.getElseStatement() === node;
}

/** `a && b && c` cuesta 1; cada cambio de operador suma otro. En JSX no cuenta: es render condicional. */
function logicalCost(node: Node): number {
  if (!Node.isBinaryExpression(node) || !LOGICAL.has(node.getOperatorToken().getKind())) return 0;
  const parent = node.getParent();
  if (Node.isJsxExpression(parent)) return 0;
  const sameOperator = Node.isBinaryExpression(parent) &&
    parent.getOperatorToken().getKind() === node.getOperatorToken().getKind();
  return sameOperator ? 0 : 1;
}

/**
 * Complejidad cognitiva (algoritmo publicado por SonarSource): mide lo que
 * cuesta leer una función, penalizando el anidamiento. Cada función se puntúa
 * por separado para que un componente no pague por sus manejadores.
 */
export function cognitiveComplexity(fn: FunctionNode): number {
  let total = 0;
  const visit = (node: Node, nesting: number): void => {
    if (isFunctionNode(node) || Node.isClassDeclaration(node)) return;
    total += logicalCost(node);
    if ((Node.isBreakStatement(node) || Node.isContinueStatement(node)) && node.getLabel()) total += 1;
    let childNesting = nesting;
    if (isElseIf(node)) total += 1;
    else if (isNestingStructure(node)) {
      total += 1 + nesting;
      childNesting = nesting + 1;
    }
    if (Node.isIfStatement(node)) {
      const otherwise = node.getElseStatement();
      if (otherwise && !Node.isIfStatement(otherwise)) total += 1;
    }
    node.forEachChild((child) => visit(child, childNesting));
  };
  fn.getBody()?.forEachChild((child) => visit(child, 0));
  return total;
}

/** Primer bloque que supera la profundidad permitida dentro de la función. */
export function firstTooDeep(fn: FunctionNode, limit: number): { node: Node; depth: number } | undefined {
  let found: { node: Node; depth: number } | undefined;
  const visit = (node: Node, depth: number): void => {
    if (found || isFunctionNode(node)) return;
    const isBlock = (isNestingStructure(node) && !Node.isConditionalExpression(node) && !Node.isCatchClause(node)) || Node.isTryStatement(node);
    const next = isBlock && !isElseIf(node) ? depth + 1 : depth;
    if (next > limit) {
      found = { node, depth: next };
      return;
    }
    node.forEachChild((child) => visit(child, next));
  };
  fn.getBody()?.forEachChild((child) => visit(child, 0));
  return found;
}
