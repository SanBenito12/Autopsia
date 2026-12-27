import * as path from 'path';
import { CallExpression, Node, ObjectLiteralExpression, SourceFile, SyntaxKind } from 'ts-morph';
import { RegisteredScreen, ScreenLinks } from '../../domain/types';
import { nodesOf, openingsOf, tagOf } from '../checks/ast';
import { literalOf } from '../routes/router';

const NAVIGATORS = /^create\w*Navigator$/;
const MOVES = new Set(['navigate', 'push', 'replace', 'jumpTo', 'popTo', 'navigateDeprecated']);
/** `navigation`, `navigationRef.current`, `props.navigation`, `useNavigation()`; el `router` de Expo usa rutas, no nombres. */
const NAVIGATION = /(^|\.)\w*navigat(ion|or)(Ref)?(\.current|\(\))?[!?]?$/i;

/** Pantalla registrada; sin nombre si solo se sabe al ejecutar. */
interface Entry {
  name?: string;
  component?: Node;
}

const isKnown = <T>(value: T | undefined): value is T => value !== undefined;
const expressionOf = (node: Node | undefined): Node | undefined => Node.isJsxExpression(node) ? node.getExpression() : node;

/** `<Stack.Screen name="Home" component={HomeScreen}>`; sin `name` es otro componente que también se llama Screen. */
function screenTags(sf: SourceFile): Entry[] {
  return openingsOf(sf).filter((element) => /\.Screen$/.test(tagOf(element))).flatMap((element): Entry[] => {
    const attributes = element.getAttributes();
    const valueOf = (name: string) => attributes.filter(Node.isJsxAttribute).find((attribute) => attribute.getNameNode().getText() === name);
    const name = valueOf('name');
    if (!name) return attributes.some((attribute) => Node.isJsxSpreadAttribute(attribute)) ? [{}] : [];
    return [{ name: literalOf(expressionOf(name.getInitializer())), component: expressionOf(valueOf('component')?.getInitializer()) }];
  });
}

function valueIn(object: ObjectLiteralExpression, name: string): Node | undefined {
  const property = object.getProperty(name);
  return Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
}

/** `{ Home: HomeScreen }` o `{ Home: { screen: HomeScreen } }` */
function entriesIn(screens: Node | undefined): Entry[] {
  if (!screens) return [];
  if (!Node.isObjectLiteralExpression(screens)) return [{}];
  return screens.getProperties().map((property): Entry => {
    if (Node.isShorthandPropertyAssignment(property)) return { name: property.getName(), component: property.getNameNode() };
    if (!Node.isPropertyAssignment(property) || Node.isComputedPropertyName(property.getNameNode())) return {};
    const value = property.getInitializer();
    return { name: property.getName().replace(/^['"]|['"]$/g, ''), component: Node.isObjectLiteralExpression(value) ? valueIn(value, 'screen') : value };
  });
}

/** API estática: `createNativeStackNavigator({ screens: { Home: HomeScreen }, groups: { … } })`. */
function staticScreens(call: CallExpression): Entry[] {
  const config = call.getArguments()[0];
  if (!config || !NAVIGATORS.test(call.getExpression().getText())) return [];
  if (!Node.isObjectLiteralExpression(config)) return [{}];
  const groups = valueIn(config, 'groups');
  const grouped = Node.isObjectLiteralExpression(groups)
    ? groups.getProperties().map((group) => Node.isPropertyAssignment(group) ? group.getInitializer() : undefined) : [];
  return [config, ...grouped].flatMap((scope) => Node.isObjectLiteralExpression(scope) ? entriesIn(valueIn(scope, 'screens')) : [{}]);
}

/** Archivo del que se importa cada nombre, relativo al proyecto. */
function importedFiles(sf: SourceFile, root: string): Map<string, string> {
  return new Map(sf.getImportDeclarations().flatMap((declaration): [string, string][] => {
    const target = declaration.getModuleSpecifierSourceFile();
    if (!target || target.isInNodeModules()) return [];
    const names = [declaration.getDefaultImport()?.getText(), ...declaration.getNamedImports().map((item) => item.getAliasNode()?.getText() ?? item.getName())];
    return names.filter(isKnown).map((name) => [name, path.relative(root, target.getFilePath())]);
  }));
}

/** `navigate('Home')`, `navigate({ name: 'Home' })` y la pantalla interior de `navigate('Tabs', { screen: 'Home' })`. */
function destinations(call: CallExpression): string[] {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee) || !MOVES.has(callee.getName()) || !NAVIGATION.test(callee.getExpression().getText())) return [];
  const [target, params] = call.getArguments();
  const direct = literalOf(Node.isObjectLiteralExpression(target) ? valueIn(target, 'name') : target);
  const inner = Node.isObjectLiteralExpression(params) ? literalOf(valueIn(params, 'screen')) : undefined;
  return [direct, inner].filter(isKnown);
}

/** Lo que un archivo aporta al mapa de React Navigation; undefined si no tiene nada que ver. */
export function screenLinks(sf: SourceFile, root: string): ScreenLinks | undefined {
  if (!/navigat/i.test(sf.getFullText())) return undefined;
  const calls = nodesOf(sf, SyntaxKind.CallExpression);
  const found = [...screenTags(sf), ...calls.flatMap(staticScreens)];
  const visited = calls.flatMap((call) => destinations(call).map((name) => ({ name, line: call.getStartLineNumber() })));
  if (found.length + visited.length === 0) return undefined;
  const files = importedFiles(sf, root);
  const registered = found.flatMap(({ name, component }): RegisteredScreen[] => {
    const label = Node.isIdentifier(component) ? component.getText() : undefined;
    return name === undefined ? [] : [{ name, ...(label && { component: label, file: files.get(label) }) }];
  });
  return { registered, hasUnknown: registered.length < found.length, visited };
}
