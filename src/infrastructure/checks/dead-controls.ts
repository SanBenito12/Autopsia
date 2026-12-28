import { JsxAttribute, Node, SourceFile, Symbol as TsSymbol } from 'ts-morph';
import { definitionsOf, Fact, factAt, isFunctionNode, mayContainJsx, Opening, openingsOf, shorten, tagOf } from './ast';

const HANDLERS = new Set(['onPress', 'onClick', 'onSubmit']);
const LABELS = new Set(['title', 'label', 'text', 'accessibilityLabel', 'aria-label']);
/** Un control con más piezas suele ser un contenedor que solo frena el toque, como el fondo de un modal. */
const MAX_PIECES = 4;
const PROMISES = /coming soon|not implemented|pr[oó]ximamente|por implementar|pendiente|en desarrollo|\btodo\b/i;
/** Props con las que otro componente o el navegador ponen la acción. */
const DELEGATED = /^(on[A-Z]\w*|href|type|form|formAction|commandfor|commandFor|popovertarget|popoverTarget|ref|disabled|aria-disabled|asChild|as|command)$/;
/** Catálogos de componentes: ahí un botón sin acción es un ejemplo. */
const SHOWCASE = /\/(storybook|stories|playground)\//i;
const NATIVE_CONTROLS = new Set(['TouchableOpacity', 'TouchableHighlight', 'Pressable', 'Button']);

const attributesOf = (element: Opening): JsxAttribute[] => element.getAttributes().filter(Node.isJsxAttribute);
const nameOf = (attribute: JsxAttribute): string => attribute.getNameNode().getText();

/** Lo escrito entre comillas, o la expresión completa: `t('pay')` se queda en pay. */
const textOf = (node: Node | undefined): string | undefined => {
  const source = node?.getText().replace(/^\{|\}$/g, '');
  return source && (/['"`]([^'"`]+)['"`]/.exec(source)?.[1] ?? `{${source}}`);
};

/** Texto que ve la persona en el control, o undefined si no es un botón reconocible. */
function labelOf(element: Opening): string | undefined {
  const parent = element.getParent();
  const label = attributesOf(element).find((attribute) => LABELS.has(nameOf(attribute)));
  const written = label && textOf(label.getInitializer());
  if (!Node.isJsxElement(parent) || Node.isJsxSelfClosingElement(element)) return written;
  const inside = parent.getJsxChildren().flatMap((child) => [child, ...child.getDescendants()]);
  if (inside.filter((node) => Node.isJsxOpeningElement(node) || Node.isJsxSelfClosingElement(node)).length > MAX_PIECES) return undefined;
  const text = inside.filter(Node.isJsxText).map((node) => node.getText().trim()).find(Boolean);
  const translated = inside.filter(Node.isCallExpression).find((call) => /^(t|_|i18n\.t|translate)$/.test(call.getExpression().getText()));
  return text ?? (translated && textOf(translated)) ?? written;
}

type Emptiness = 'empty-handler' | 'placeholder-handler' | 'coming-soon' | undefined;

/** `toast('Próximamente')`: no hace nada, pero se lo dice a la persona. */
const announces = (action: string): boolean => /^(\w+\.)?(alert|show|toast)\w*\(/i.test(action) && PROMISES.test(action);

/** ¿La función no hace nada, o solo escribe en consola o anuncia que falta hacerla? */
function emptinessOf(handler: Node | undefined): Emptiness {
  if (!handler || !isFunctionNode(handler)) return undefined;
  const body = handler.getBody();
  const statements = Node.isBlock(body) ? body.getStatements() : [];
  if (Node.isBlock(body) && statements.length === 0) {
    const note = body.getText().replace(/^\{|\}$/g, '').trim();
    return note === '' || PROMISES.test(note) ? 'empty-handler' : undefined;
  }
  const actions = Node.isBlock(body) ? statements.map((statement) => statement.getText()) : [body?.getText() ?? ''];
  if (!actions.every((action) => /^console\.\w+\(/.test(action) || announces(action))) return undefined;
  return actions.some(announces) ? 'coming-soon' : 'placeholder-handler';
}

function deadHandlers(element: Opening): Fact[] {
  // Un enlace ya lleva a algún sitio, y un control desactivado no se puede tocar.
  if (attributesOf(element).some((attribute) => /^((aria-)?disabled|to|href)$/.test(nameOf(attribute)))) return [];
  return attributesOf(element).filter((attribute) => HANDLERS.has(nameOf(attribute))).flatMap((attribute) => {
    const value = attribute.getInitializer();
    const kind = emptinessOf(Node.isJsxExpression(value) ? value.getExpression() : undefined);
    const label = kind && labelOf(element);
    return kind && label ? [factAt(kind, attribute, shorten(label))] : [];
  });
}

/** `<Dialog.Trigger asChild><button>`: la acción la pone el componente que lo envuelve. */
function isWrapped(element: Opening): boolean {
  const own = Node.isJsxSelfClosingElement(element) ? element : element.getParent();
  const outer = own?.getFirstAncestor((ancestor) => Node.isJsxElement(ancestor));
  const wrapper = Node.isJsxElement(outer) ? outer.getOpeningElement() : undefined;
  return !!wrapper && (attributesOf(wrapper).some((attribute) => nameOf(attribute) === 'asChild') || /Trigger|Close|Link|Action|Cancel|Tooltip/.test(tagOf(wrapper)));
}

/** El formulario puede estar en otro componente del mismo archivo: `<form><SubmitButton /></form>`. */
const hasForm = (sf: SourceFile): boolean => openingsOf(sf).some((element) => /form$/i.test(tagOf(element)));

/** `type="button"` renuncia a enviar el formulario: sin onClick no hace nada, esté donde esté. */
const isPlainButton = (attribute: JsxAttribute): boolean =>
  nameOf(attribute) === 'type' && /^\{?['"`]button['"`]\}?$/.test(attribute.getInitializer()?.getText() ?? '');

/** Botón que se ve, pero no tiene nada que hacer al tocarlo. */
function inertControl(element: Opening, native: Set<string>): Fact[] {
  const isWebButton = tagOf(element) === 'button';
  if (!isWebButton && !native.has(tagOf(element))) return [];
  if (element.getAttributes().some((attribute) => Node.isJsxSpreadAttribute(attribute))) return [];
  const attributes = attributesOf(element);
  if (attributes.some((attribute) => DELEGATED.test(nameOf(attribute)) && !isPlainButton(attribute))) return [];
  const submits = isWebButton && !attributes.some(isPlainButton) && hasForm(element.getSourceFile());
  const label = labelOf(element);
  return !label || submits || isWrapped(element) ? [] : [factAt('inert-control', element, shorten(label))];
}

const requiredHandlers = new WeakMap<TsSymbol, string[]>();

/** Funciones que un componente del proyecto exige y no admite que falten: `onPress: () => void`. */
function handlersNeededBy(element: Opening): string[] {
  const tag = element.getTagNameNode();
  const symbol = Node.isIdentifier(tag) && /^[A-Z]/.test(tag.getText()) ? tag.getSymbol() : undefined;
  if (!symbol || !definitionsOf(tag).some((definition) => !definition.getSourceFile().isInNodeModules() && !definition.getSourceFile().isDeclarationFile())) return [];
  const known = requiredHandlers.get(symbol);
  if (known) return known;
  const props = tag.getType().getCallSignatures()[0]?.getParameters()[0]?.getTypeAtLocation(tag);
  const names = (props?.getProperties() ?? []).filter((property) => {
    if (!/^on[A-Z]/.test(property.getName()) || property.isOptional()) return false;
    const type = property.getTypeAtLocation(tag);
    return !type.isNullable() && type.getCallSignatures().length > 0;
  }).map((property) => property.getName());
  requiredHandlers.set(symbol, names);
  return names;
}

/** `<QuickAction label="Vacaciones" />` sin el `onPress` que el componente llama al tocarlo. */
function missingHandlers(element: Opening): Fact[] {
  if (element.getAttributes().some((attribute) => Node.isJsxSpreadAttribute(attribute))) return [];
  const given = new Set(attributesOf(element).map(nameOf));
  return handlersNeededBy(element).filter((name) => !given.has(name))
    .map((name) => ({ ...factAt('missing-handler', element, tagOf(element)), params: { p0: tagOf(element), p1: name } }));
}

function nativeControls(sf: SourceFile): Set<string> {
  const named = sf.getImportDeclarations().filter((declaration) => declaration.getModuleSpecifierValue() === 'react-native')
    .flatMap((declaration) => declaration.getNamedImports().map((item) => item.getAliasNode()?.getText() ?? item.getName()));
  return new Set(named.filter((name) => NATIVE_CONTROLS.has(name)));
}

/** Controles a medio hacer: se ven terminados, pero no hacen nada. */
export function deadControlFacts(sf: SourceFile): Fact[] {
  if (!mayContainJsx(sf) || SHOWCASE.test(sf.getFilePath())) return [];
  const native = nativeControls(sf);
  return openingsOf(sf).flatMap((element) => [...deadHandlers(element), ...inertControl(element, native), ...missingHandlers(element)]);
}
