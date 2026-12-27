import { CallExpression, Node, SyntaxKind } from 'ts-morph';
import { enclosingFunction, FunctionNode, isFunctionNode } from './ast';

/** Solo cuenta la función que posee el recurso, nunca el efecto exterior de otro callback. */
export function ownerEffect(call: CallExpression): FunctionNode | undefined {
  const fn = enclosingFunction(call);
  const parent = fn?.getParent();
  if (!fn || !Node.isCallExpression(parent) || parent.getArguments()[0] !== fn) return undefined;
  return /^(React\.)?use(Layout)?Effect$/.test(parent.getExpression().getText()) ? fn : undefined;
}

export function assignedHandle(call: CallExpression): Node | undefined {
  const parent = call.getParent();
  if (Node.isVariableDeclaration(parent)) return parent.getNameNode();
  if (Node.isBinaryExpression(parent) && parent.getOperatorToken().getKind() === SyntaxKind.EqualsToken) return parent.getLeft();
  return undefined;
}

/** Los símbolos distinguen dos variables del mismo nombre, incluso dentro del cleanup. */
export function sameHandle(left?: Node, right?: Node): boolean {
  if (!left || !right) return false;
  if (Node.isNonNullExpression(right) || Node.isParenthesizedExpression(right)) return sameHandle(left, right.getExpression());
  if (Node.isPropertyAccessExpression(left) && Node.isPropertyAccessExpression(right)) {
    return left.getName() === right.getName() && sameHandle(left.getExpression(), right.getExpression());
  }
  if (Node.isStringLiteral(left) && Node.isStringLiteral(right)) return left.getLiteralValue() === right.getLiteralValue();
  if (!Node.isIdentifier(left) || !Node.isIdentifier(right)) return left.getKind() === SyntaxKind.ThisKeyword && right.getKind() === SyntaxKind.ThisKeyword;
  return left.getText() === right.getText() && left.getSymbol() === right.getSymbol();
}

export function returnsOf(fn: FunctionNode): Node[] {
  const body = fn.getBody();
  if (!body) return [];
  if (!Node.isBlock(body)) return [body];
  return body.getDescendantsOfKind(SyntaxKind.ReturnStatement)
    .filter(statement => enclosingFunction(statement) === fn)
    .flatMap(statement => statement.getExpression() ?? []);
}

function resolveCleanup(value: Node): FunctionNode | undefined {
  if (isFunctionNode(value)) return value;
  if (!Node.isIdentifier(value)) return undefined;
  const declaration = value.getSymbol()?.getValueDeclaration();
  const fn = Node.isVariableDeclaration(declaration) ? declaration.getInitializer() : declaration;
  return fn && isFunctionNode(fn) ? fn : undefined;
}

function ownCalls(fn: FunctionNode): CallExpression[] {
  return fn.getDescendantsOfKind(SyntaxKind.CallExpression).filter(call => enclosingFunction(call) === fn);
}

/** Admite return dispose y return () => dispose(). No entra en callbacks no invocados. */
export function cleanupCalls(effect: FunctionNode): CallExpression[] {
  const calls = returnsOf(effect).flatMap(value => {
    const fn = resolveCleanup(value);
    return fn ? ownCalls(fn) : [];
  });
  const delegated = calls.flatMap(call => {
    if (call.getArguments().length) return [];
    const helper = resolveCleanup(call.getExpression());
    return helper && enclosingFunction(helper) === effect ? ownCalls(helper) : [];
  });
  return [...calls, ...delegated];
}
