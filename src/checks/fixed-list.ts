import { BindingElement, Node } from 'ts-morph';

const CONSTANT_NAME = /^[A-Z][A-Z0-9_]+$/;

/**
 * ¿La lista es fija? Un arreglo literal o una constante en MAYÚSCULAS, siguiendo
 * hasta 3 saltos de definición: variable → propiedad devuelta por un hook → …
 */
export function isFixedList(expr: Node, depth = 0): boolean {
  let node = expr;
  while (Node.isAsExpression(node) || Node.isSatisfiesExpression(node) || Node.isParenthesizedExpression(node) || Node.isNonNullExpression(node)) {
    node = node.getExpression();
  }
  if (Node.isArrayLiteralExpression(node)) return true;
  const nameNode = Node.isIdentifier(node) ? node : Node.isPropertyAccessExpression(node) ? node.getNameNode() : undefined;
  if (!nameNode) return false;
  if (CONSTANT_NAME.test(nameNode.getText())) return true;
  if (depth >= 3) return false;
  let definitions: Node[] = [];
  try { definitions = nameNode.getDefinitionNodes(); } catch { return false; }
  return definitions.some((def) => {
    const value = Node.isBindingElement(def) ? destructuredValue(def)
      : Node.isVariableDeclaration(def) || Node.isPropertyAssignment(def) ? def.getInitializer()
      : Node.isShorthandPropertyAssignment(def) ? def.getNameNode() : undefined;
    return !!value && value !== nameNode && isFixedList(value, depth + 1);
  });
}

/** `const { tabs } = useScreen()`: la propiedad `tabs` del valor que devuelve el hook. */
function destructuredValue(binding: BindingElement): Node | undefined {
  const declaration = binding.getParent().getParent();
  if (!Node.isVariableDeclaration(declaration)) return undefined;
  const source = declaration.getInitializer();
  const name = binding.getPropertyNameNode()?.getText() ?? binding.getName();
  const property = source?.getType().getProperty(name)?.getValueDeclaration();
  if (Node.isPropertyAssignment(property)) return property.getInitializer();
  if (Node.isShorthandPropertyAssignment(property)) return property.getNameNode();
  return undefined;
}
