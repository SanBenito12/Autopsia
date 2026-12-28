import * as path from 'path';
import { CallExpression, Node, ObjectLiteralExpression, SourceFile, SyntaxKind } from 'ts-morph';
import { RegisteredScreen, ScreenLinks } from '../../domain/types';
import { definitionsOf, FunctionNode, nodesOf, openingsOf, tagOf } from '../checks/ast';
import { functionsBehind, unwrap } from '../checks/callees';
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

/** El tipo de `'Home' as never` ya no dice nada: hay que leer lo que hay escrito. */
const writtenIn = (node: Node | undefined): string | undefined => literalOf(unwrap(node));

/** Archivo del que se importa cada nombre, relativo al proyecto. */
function importedFiles(sf: SourceFile, root: string): Map<string, string> {
  return new Map(sf.getImportDeclarations().flatMap((declaration): [string, string][] => {
    const target = declaration.getModuleSpecifierSourceFile();
    if (!target || target.isInNodeModules()) return [];
    const names = [declaration.getDefaultImport()?.getText(), ...declaration.getNamedImports().map((item) => item.getAliasNode()?.getText() ?? item.getName())];
    return names.filter(isKnown).map((name) => [name, path.relative(root, target.getFilePath())]);
  }));
}

/** `navigation.navigate(…)`, también escrito `(navigationRef.navigate as any)(…)`. */
function isMove(call: CallExpression): boolean {
  const callee = unwrap(call.getExpression());
  return Node.isPropertyAccessExpression(callee) && MOVES.has(callee.getName()) && NAVIGATION.test(callee.getExpression().getText());
}

/** Cómo se suele llamar a la función que envuelve a `navigate`. Evita seguir cualquier función del proyecto. */
const HELPER_NAME = /navigat|goTo|^go[A-Z]|open|push|replace|redirect|show|irA|abrir/i;
const MAX_HELPERS = 3;

/** Posición del parámetro que acaba siendo la pantalla: 0 en `(screen) => { close(); navigation.navigate(screen); }`. */
function screenParameter(fn: FunctionNode, depth: number): number {
  const names = fn.getParameters().map((parameter) => parameter.getName());
  for (const call of fn.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const position = isMove(call) ? 0 : helperPosition(call, depth + 1);
    const passed = position < 0 ? undefined : unwrap(call.getArguments()[position]);
    const parameter = Node.isIdentifier(passed) && definitionsOf(passed).some((definition) => definition.getParent() === fn) ? names.indexOf(passed.getText()) : -1;
    if (parameter >= 0) return parameter;
  }
  return -1;
}

/** Argumento que recibe la pantalla cuando se llama a una función propia que navega; -1 si no navega. */
function helperPosition(call: CallExpression, depth = 0): number {
  if (depth > MAX_HELPERS || call.getArguments().length === 0) return -1;
  const callee = unwrap(call.getExpression());
  const name = Node.isPropertyAccessExpression(callee) ? callee.getName() : callee?.getText() ?? '';
  const [helper] = HELPER_NAME.test(name) ? functionsBehind(callee) ?? [] : [];
  return helper ? screenParameter(helper, depth) : -1;
}

/** `navigate('Home')`, `navigate({ name: 'Home' })` y la pantalla interior de `navigate('Tabs', { screen: 'Home' })`. */
function destinations(call: CallExpression): string[] {
  if (!isMove(call)) {
    const position = call.getArguments().some((argument) => writtenIn(argument) !== undefined) ? helperPosition(call) : -1;
    return position < 0 ? [] : [writtenIn(call.getArguments()[position])].filter(isKnown);
  }
  const [target, params] = call.getArguments().map(unwrap);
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
