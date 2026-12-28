import { ArrowFunction, CallExpression, FunctionExpression, JsxAttribute, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, containsJsx, definitionsOf, enclosingFunction, Fact, factAt, FunctionNode, functionName, functionsOf, inlineCallback, isReactScope, Opening, openingsOf, tagOf } from './ast';
import { functionsBehind, unwrap } from './callees';
import { stateChangedBy } from './react-hooks';

const attributesOf = (element: Opening): JsxAttribute[] => element.getAttributes().filter(Node.isJsxAttribute);
const attributeOf = (element: Opening, name: string): JsxAttribute | undefined => attributesOf(element).find((attribute) => attribute.getNameNode().getText() === name);
const hasAny = (element: Opening, names: RegExp): boolean =>
  element.getAttributes().some((attribute) => Node.isJsxSpreadAttribute(attribute) || names.test(attribute.getNameNode().getText()));

function valueOf(attribute: JsxAttribute | undefined): Node | undefined {
  const value = attribute?.getInitializer();
  return Node.isJsxExpression(value) ? unwrap(value.getExpression()) : value;
}

/** ¿Se lee esa variable? `Date.now()` no es el estado `now`, ni `reply.items` el estado `items`. */
function mentions(node: Node | undefined, name: string): boolean {
  const isRead = (identifier: Node): boolean => {
    const parent = identifier.getParent();
    const isMember = (Node.isPropertyAccessExpression(parent) || Node.isPropertyAssignment(parent)) && parent.getNameNode() === identifier;
    return identifier.getText() === name && !isMember;
  };
  return !!node && (Node.isIdentifier(node) ? isRead(node) : node.getDescendantsOfKind(SyntaxKind.Identifier).some(isRead));
}

/** `(items) => setItems(items)`: ese `items` es el que llega, no el estado. */
const isRedefined = (node: Node, name: string, effect: FunctionNode): boolean =>
  [node, ...node.getDescendantsOfKind(SyntaxKind.Identifier)].filter((part) => part.getText() === name)
    .some((identifier) => definitionsOf(identifier).some((definition) => effect.containsRange(definition.getPos(), definition.getEnd())));

const REPEATS = /^(window\.|globalThis\.)?setInterval$/;
const LISTENS = /\.(addEventListener|addListener|subscribe|on)$/;

/** `setInterval(() => setCount(count + 1))` con `[]`: el efecto se queda con el primer `count` y siempre calcula lo mismo. */
function staleStates(call: CallExpression, callee: string): Fact[] {
  const [, dependencies] = call.getArguments();
  const effect = inlineCallback(call);
  if (!/^(React\.)?use(Layout)?Effect$/.test(callee) || !effect || !Node.isArrayLiteralExpression(dependencies)) return [];
  const watched = dependencies.getElements().map((element) => element.getText());
  return effect.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((setter): Fact[] => {
    const state = stateChangedBy(setter);
    const value = setter.getArguments()[0];
    if (!state || watched.includes(state) || Node.isArrowFunction(value) || !mentions(value, state) || isRedefined(value, state, effect)) return [];
    const source = setter.getAncestors().filter(Node.isCallExpression).map((ancestor) => ancestor.getExpression().getText()).find((name) => REPEATS.test(name) || LISTENS.test(name));
    return source ? [factAt('stale-state', setter, state, REPEATS.test(source) ? 'confirmed' : 'probable')] : [];
  });
}

/** ¿Es esta la variable de estado de un `useState`? */
function isState(identifier: Node): boolean {
  const [definition] = definitionsOf(identifier);
  const pattern = Node.isBindingElement(definition) ? definition.getParent() : undefined;
  const holder = Node.isArrayBindingPattern(pattern) && pattern.getElements()[0] === definition ? pattern.getParent() : undefined;
  const source = Node.isVariableDeclaration(holder) ? holder.getInitializer() : undefined;
  return Node.isCallExpression(source) && /^(React\.)?use(State|Reducer)$/.test(source.getExpression().getText());
}

/** `useCallback(() => save(form), [])`: la función se queda con el `form` del primer render. */
function missingDependencies(call: CallExpression, callee: string): Fact[] {
  const [, dependencies] = call.getArguments();
  const callback = inlineCallback(call);
  if (!/^(React\.)?use(Callback|Memo)$/.test(callee) || !callback || !Node.isArrayLiteralExpression(dependencies)) return [];
  if (/exhaustive-deps/.test(call.getText()) || /exhaustive-deps[^\n]*\n[^\n]*$/.test(call.getSourceFile().getFullText().slice(0, dependencies.getStart()))) return [];
  const listed = new Set(dependencies.getDescendantsOfKind(SyntaxKind.Identifier).map((identifier) => identifier.getText()));
  const missing = callback.getDescendantsOfKind(SyntaxKind.Identifier).find((identifier) => !listed.has(identifier.getText()) && mentions(identifier, identifier.getText()) && isState(identifier));
  return missing ? [factAt('missing-dependency', missing, missing.getText())] : [];
}

const MUTATORS = /^(push|pop|shift|unshift|splice|sort|reverse|fill|set|add|delete|clear)$/;

function rootOf(node: Node | undefined): Node | undefined {
  const value = unwrap(node);
  return Node.isPropertyAccessExpression(value) || Node.isElementAccessExpression(value) ? rootOf(value.getExpression()) : value;
}

function changes(callback: ArrowFunction | FunctionExpression, name: string): boolean {
  const isOwn = (node: Node | undefined): boolean => rootOf(node)?.getText() === name;
  return callback.getDescendantsOfKind(SyntaxKind.BinaryExpression).some((node) => /^[-+*/]?=$/.test(node.getOperatorToken().getText()) && node.getLeft().getText() !== name && isOwn(node.getLeft())) ||
    callback.getDescendantsOfKind(SyntaxKind.CallExpression).some((node) => { const callee = node.getExpression(); return Node.isPropertyAccessExpression(callee) && MUTATORS.test(callee.getName()) && isOwn(callee.getExpression()); });
}

/** `setForm((previous) => { previous.name = name; return previous; })`: React ve el mismo objeto y no vuelve a pintar. */
function mutatedUpdates(call: CallExpression): Fact[] {
  const update = inlineCallback(call);
  const name = update?.getParameters()[0]?.getName();
  if (!update || !name || !stateChangedBy(call) || !changes(update, name)) return [];
  const returnsSame = update.getDescendantsOfKind(SyntaxKind.ReturnStatement).some((statement) => enclosingFunction(statement) === update && unwrap(statement.getExpression())?.getText() === name);
  return returnsSame ? [factAt('mutated-state', call, name, 'confirmed')] : [];
}

/** `setTotal(price * 2)` suelto en el componente: pintar cambia el estado y el estado vuelve a pintar. */
function statesInRender(call: CallExpression): Fact[] {
  const statement = call.getParent();
  const fn = enclosingFunction(call);
  if (!Node.isExpressionStatement(statement) || !fn || !isReactScope(fn) || statement.getParent() !== fn.getBody() || !stateChangedBy(call)) return [];
  const isOwn = call.getExpression().getSymbol()?.getDeclarations().some((declaration) => enclosingFunction(declaration) === fn);
  return isOwn ? [factAt('state-in-render', call, `${call.getExpression().getText()}()`)] : [];
}

const KEEPS_SOMETHING = /<(input|textarea|select|TextInput|ScrollView|FlatList|video|iframe)\b|\buse(State|Effect|Ref|Reducer)\(/;

/** Un componente creado dentro de otro es distinto en cada render: lo que se escribe en él se pierde. */
function nestedComponents(sf: SourceFile): Fact[] {
  const used = new Set(openingsOf(sf).map(tagOf));
  return functionsOf(sf).flatMap((fn): Fact[] => {
    const name = functionName(fn);
    const holder = Node.isFunctionDeclaration(fn) ? fn : fn.getParent();
    const isDefined = Node.isFunctionDeclaration(fn) || Node.isVariableDeclaration(holder);
    if (!name || !isDefined || !/^[A-Z]/.test(name) || !used.has(name) || !containsJsx(fn)) return [];
    const owner: FunctionNode | undefined = holder && enclosingFunction(holder);
    if (!owner || !isReactScope(owner) || !openingsOf(sf).some((element) => tagOf(element) === name && owner.containsRange(element.getPos(), element.getEnd()))) return [];
    return [factAt('nested-component', fn, name, KEEPS_SOMETHING.test(fn.getText()) ? 'probable' : 'suggestion')];
  });
}

/** `key={Math.random()}`: React tira la fila y la crea de nuevo cada vez. */
function randomKeys(element: Opening): Fact[] {
  const value = valueOf(attributeOf(element, 'key'))?.getText() ?? '';
  const made = /\b(Math\.random|Date\.now|(crypto\.)?randomUUID|uuid(v4)?|nanoid)\(/.exec(value)?.[0];
  return made ? [factAt('random-key', element, `${made})`)] : [];
}

/** `onPress={() => navigation.goBack}`: nombra la función y no la llama. */
function uncalledHandlers(element: Opening): Fact[] {
  return attributesOf(element).filter((attribute) => /^on[A-Z]/.test(attribute.getNameNode().getText())).flatMap((attribute) => {
    const handler = valueOf(attribute);
    const body = Node.isArrowFunction(handler) ? handler.getBody() : undefined;
    const only = Node.isBlock(body) && body.getStatements().length === 1 ? body.getStatements()[0].asKind(SyntaxKind.ExpressionStatement)?.getExpression() : body;
    const named = unwrap(only);
    const isFunction = (Node.isIdentifier(named) || Node.isPropertyAccessExpression(named)) && named.getType().getNonNullableType().getCallSignatures().length > 0;
    return isFunction ? [factAt('uncalled-handler', attribute, named.getText())] : [];
  });
}

/** `function Button({ onPress })` que nunca usa `onPress`: quien lo ponga verá un botón que no responde. */
function ignoredHandlers(sf: SourceFile): Fact[] {
  return functionsOf(sf).filter(isReactScope).flatMap((fn) => {
    const received = fn.getParameters()[0]?.getNameNode();
    if (!Node.isObjectBindingPattern(received)) return [];
    const elements = received.getElements();
    // `{ onPress, ...rest }` puede servir justo para no pasarlo más abajo.
    if (elements.some((element) => element.getDotDotDotToken())) return [];
    const used = new Set([fn.getBody(), ...elements.map((element) => element.getInitializer())].flatMap((node) => node?.getText().match(/[\w$]+/g) ?? []));
    return elements.filter((element) => !element.getPropertyNameNode() && /^on[A-Z]/.test(element.getName()) && !used.has(element.getName()))
      .map((element) => factAt('ignored-handler', element, element.getName()));
  });
}

const NOT_WRITTEN = /^['"](hidden|submit|button|reset|image|radio|checkbox)['"]$/;

/** `<Field value={name} />`, cuando `Field` sabe avisar de lo que se escribe y nadie lo recoge. */
function isFrozenField(element: Opening): boolean {
  const props = element.getTagNameNode().getType().getCallSignatures()[0]?.getParameters()[0]?.getTypeAtLocation(element);
  const accepts = props && !props.isAny() ? props.getProperties().map((property) => property.getName()) : [];
  const isField = accepts.includes('value') && accepts.includes('onChangeText');
  return isField && !hasAny(element, /^(on(Change|Value|Input|EndEditing|Press|KeyPress)\w*|editable|readOnly|disabled|isDisabled|pointerEvents)$/);
}

/** Un campo con `value` y sin `onChange` no deja escribir. */
function frozenInputs(element: Opening): Fact[] {
  const tag = tagOf(element);
  const value = valueOf(attributeOf(element, 'value'));
  if (value && /^[A-Z]/.test(tag) && tag !== 'TextInput') return isFrozenField(element) ? [factAt('frozen-input', element, tag)] : [];
  const isWeb = /^(input|textarea|select)$/.test(tag);
  if (!value || (!isWeb && tag !== 'TextInput') || value.getText() === 'undefined') return [];
  if (NOT_WRITTEN.test(valueOf(attributeOf(element, 'type'))?.getText() ?? '')) return [];
  const answers = isWeb ? /^(on(Change|Input|BeforeInput)(Capture)?|readOnly|disabled)$/ : /^(onChange(Text)?|onEndEditing|onKeyPress|editable|readOnly|pointerEvents)$/;
  return hasAny(element, answers) ? [] : [factAt('frozen-input', element, tag)];
}

function lets(fn: FunctionNode): boolean {
  const event = fn.getParameters()[0]?.getName();
  if (/preventDefault/.test(fn.getText())) return false;
  return !event || !fn.getDescendantsOfKind(SyntaxKind.CallExpression).some((call) => call.getArguments().some((argument) => mentions(argument, event)));
}

/** `<form onSubmit={save}>` sin `preventDefault()`: el navegador recarga la página y se pierde todo. */
function reloadingForms(element: Opening): Fact[] {
  if (tagOf(element) !== 'form' || hasAny(element, /^action$/)) return [];
  const functions = functionsBehind(valueOf(attributeOf(element, 'onSubmit')));
  return functions?.length && functions.every(lets) ? [factAt('submit-reload', element, 'onSubmit')] : [];
}

/** En React Native, una imagen de internet no sabe cuánto mide hasta que se lo dices. */
function sizelessImages(element: Opening): Fact[] {
  const source = valueOf(attributeOf(element, 'source'));
  if (tagOf(element) !== 'Image' || !Node.isObjectLiteralExpression(source) || !source.getProperty('uri') || hasAny(element, /^(style|width|height|className|tw)$/)) return [];
  const isNative = element.getSourceFile().getImportDeclarations().some((declaration) => declaration.getModuleSpecifierValue() === 'react-native' && declaration.getNamedImports().some((named) => named.getName() === 'Image'));
  return isNative ? [factAt('sizeless-image', element, 'Image')] : [];
}

/** Trampas de React que compilan y solo se notan al usar la pantalla. */
export const reactTrapFacts = (sf: SourceFile): Fact[] => [
  ...checkCalls(sf, [staleStates, missingDependencies, mutatedUpdates, statesInRender]),
  ...nestedComponents(sf),
  ...ignoredHandlers(sf),
  ...openingsOf(sf).flatMap((element) => [...randomKeys(element), ...uncalledHandlers(element), ...frozenInputs(element), ...reloadingForms(element), ...sizelessImages(element)]),
];
