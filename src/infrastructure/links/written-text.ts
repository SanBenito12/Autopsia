import { CallExpression, Identifier, Node, ParameterDeclaration } from 'ts-morph';
import { FunctionNode, isFunctionNode } from '../checks/ast';
import { definitionOf, literalOf, returnedBy, unwrap } from '../routes/router';

/** Marca de un valor que solo se conoce al ejecutar. */
export const GAP = '\u0000';
/** Marca de un parámetro: quien llama a la función sabrá qué vale. */
export const PENDING = '\u0001';
const MAX_DEPTH = 8;

interface Bound {
  node: Node | undefined;
  scope: Scope;
}
/** Qué recibió cada parámetro de las funciones que se están siguiendo. */
export type Scope = ReadonlyMap<Node, Bound>;

const property = (object: Node | undefined, name: string): Node | undefined => {
  if (!Node.isObjectLiteralExpression(object)) return undefined;
  const found = object.getProperty(name);
  if (Node.isPropertyAssignment(found)) return found.getInitializer();
  return Node.isShorthandPropertyAssignment(found) ? found.getNameNode() : undefined;
};

/** Relaciona cada parámetro con su argumento, también `({ path, method }) => …`. */
export function bind(fn: FunctionNode, call: CallExpression, scope: Scope): Scope {
  const bound = new Map(scope);
  fn.getParameters().forEach((parameter, index) => {
    const argument = call.getArguments()[index] ?? parameter.getInitializer();
    bound.set(parameter, { node: argument, scope });
    const name = parameter.getNameNode();
    if (!Node.isObjectBindingPattern(name)) return;
    for (const element of name.getElements()) {
      const value = property(argument, element.getPropertyNameNode()?.getText() ?? element.getName());
      bound.set(element, { node: value ?? element.getInitializer(), scope });
    }
  });
  return bound;
}

/** Declaración del identificador y lo que se le pasó, si es un parámetro que se está siguiendo. */
export function boundTo(node: Node | undefined, scope: Scope): Bound | undefined {
  const declaration = Node.isIdentifier(node) ? declarationOf(node) : undefined;
  return declaration && scope.get(declaration);
}

/** `{ method }` apunta a sí mismo: interesa la variable de la que toma el valor. */
function declarationOf(node: Identifier): Node | undefined {
  const parent = node.getParent();
  if (Node.isShorthandPropertyAssignment(parent)) return parent.getValueSymbol()?.getDeclarations()[0];
  return definitionOf(node);
}

const isParameter = (node: Node | undefined): node is ParameterDeclaration => Node.isParameterDeclaration(node) ||
  (Node.isBindingElement(node) && Node.isParameterDeclaration(node.getParent().getParent()));

function identifierText(node: Identifier, scope: Scope, depth: number): string | undefined {
  const declaration = declarationOf(node);
  const bound = declaration && scope.get(declaration);
  if (bound) return bound.node ? textOf(bound.node, bound.scope, depth + 1) : undefined;
  if (isParameter(declaration)) return PENDING;
  return declaration ? declaredText(declaration, scope, depth) : undefined;
}

/** `const URL = `…``, `{ login: '/login' }` o `orders: (id) => `/orders/${id}``. */
function declaredText(declaration: Node, scope: Scope, depth: number): string | undefined {
  const holdsValue = Node.isVariableDeclaration(declaration) || Node.isPropertyAssignment(declaration) || Node.isPropertyDeclaration(declaration);
  const isStable = !Node.isVariableDeclaration(declaration) || declaration.getVariableStatement()?.getDeclarationKind() !== 'let';
  return holdsValue && isStable ? textOf(declaration.getInitializer(), scope, depth + 1) : undefined;
}

function callText(call: CallExpression, scope: Scope, depth: number): string | undefined {
  const definition = definitionOf(call.getExpression());
  const value = Node.isVariableDeclaration(definition) || Node.isPropertyAssignment(definition) || Node.isPropertyDeclaration(definition)
    ? unwrap(definition.getInitializer()) : definition;
  if (!value || !isFunctionNode(value)) return undefined;
  const inner = bind(value, call, scope);
  return returnedBy(value).map((returned) => textOf(returned, inner, depth + 1)).find((text) => text !== undefined);
}

/** Texto que tendrá la expresión, con una marca en cada parte desconocida; undefined si no hay nada escrito. */
export function textOf(node: Node | undefined, scope: Scope = new Map(), depth = 0): string | undefined {
  const value = unwrap(node);
  if (!value || depth > MAX_DEPTH) return undefined;
  const inside = (part: Node): string => textOf(part, scope, depth + 1) ?? GAP;
  if (Node.isTemplateExpression(value)) {
    return value.getTemplateSpans().reduce((text, span) => text + inside(span.getExpression()) + span.getLiteral().getLiteralText(), value.getHead().getLiteralText());
  }
  if (Node.isBinaryExpression(value) && value.getOperatorToken().getText() === '+') return inside(value.getLeft()) + inside(value.getRight());
  if (Node.isConditionalExpression(value)) return textOf(value.getWhenTrue(), scope, depth + 1) ?? textOf(value.getWhenFalse(), scope, depth + 1);
  if (Node.isCallExpression(value)) return callText(value, scope, depth);
  if (Node.isIdentifier(value)) return identifierText(value, scope, depth);
  const literal = literalOf(value);
  if (literal !== undefined || !Node.isPropertyAccessExpression(value)) return literal;
  const declaration = definitionOf(value);
  return declaration && declaredText(declaration, scope, depth);
}
