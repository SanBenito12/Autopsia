import { Expression, JsxChild, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { Fact, factAt, mayContainJsx, nodesOf, shorten } from './ast';

const NATIVE_SOURCE = /^(react-native|react-native-safe-area-context|react-native-gesture-handler)$/;
/** Componentes nativos que solo aceptan otros componentes: el texto suelto no se dibuja. */
const CONTAINERS = new Set([
  'View', 'SafeAreaView', 'ScrollView', 'KeyboardAvoidingView', 'ImageBackground', 'Modal', 'Pressable',
  'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'TouchableNativeFeedback',
]);

/** Nombres con los que este archivo conoce a los contenedores nativos. */
function containersIn(sf: SourceFile): Set<string> {
  const named = sf.getImportDeclarations().filter((declaration) => NATIVE_SOURCE.test(declaration.getModuleSpecifierValue()))
    .flatMap((declaration) => declaration.getNamedImports());
  return new Set(named.filter((item) => CONTAINERS.has(item.getName())).map((item) => item.getAliasNode()?.getText() ?? item.getName()));
}

/** Texto que acabaría pintando la expresión, también en `&&` y ternarios. */
function textIn(expression: Expression | undefined): string | undefined {
  if (Node.isParenthesizedExpression(expression)) return textIn(expression.getExpression());
  if (Node.isStringLiteral(expression) || Node.isNoSubstitutionTemplateLiteral(expression)) return expression.getLiteralValue().trim() || undefined;
  if (Node.isTemplateExpression(expression)) return expression.getText();
  if (Node.isConditionalExpression(expression)) return textIn(expression.getWhenTrue()) ?? textIn(expression.getWhenFalse());
  if (Node.isBinaryExpression(expression)) return expression.getOperatorToken().getText() === '&&' ? textIn(expression.getRight()) : undefined;
  const isValue = Node.isIdentifier(expression) || Node.isPropertyAccessExpression(expression) || Node.isCallExpression(expression);
  return isValue && expression.getType().isString() ? `{${expression.getText()}}` : undefined;
}

function looseTexts(child: JsxChild): [node: Node, text: string][] {
  if (Node.isJsxText(child)) return child.containsOnlyTriviaWhiteSpaces() ? [] : [[child, child.getText().trim()]];
  if (Node.isJsxFragment(child)) return child.getJsxChildren().flatMap(looseTexts);
  const text = Node.isJsxExpression(child) ? textIn(child.getExpression()) : undefined;
  return text === undefined ? [] : [[child, text]];
}

/** Línea donde empieza el texto: el nodo incluye los saltos y espacios anteriores. */
function lineOf(node: Node): number {
  const blank = Node.isJsxText(node) ? /^\s*/.exec(node.getText())?.[0] ?? '' : '';
  return node.getStartLineNumber() + (blank.split('\n').length - 1);
}

/** Texto fuera de `<Text>`: React Native no lo pinta y en versiones antiguas cierra la app. */
export function rawTextFacts(sf: SourceFile): Fact[] {
  if (!mayContainJsx(sf) || /\.web\.[jt]sx?$/.test(sf.getFilePath())) return [];
  const containers = containersIn(sf);
  if (containers.size === 0) return [];
  return nodesOf(sf, SyntaxKind.JsxElement).flatMap((element) => {
    const tag = element.getOpeningElement().getTagNameNode().getText();
    if (!containers.has(tag)) return [];
    return element.getJsxChildren().flatMap(looseTexts).map(([node, text]) => {
      const fact = factAt('raw-text', node, shorten(text) || ' ');
      return { ...fact, line: lineOf(node), params: { ...fact.params, p1: tag } };
    });
  });
}
