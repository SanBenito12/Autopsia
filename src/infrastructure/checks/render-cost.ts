import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, enclosingFunction, isFunctionNode, nodesOf, Fact, factAt, mayContainJsx, Opening, openingsOf, shorten, tagOf } from './ast';
import { isFixedList } from './fixed-list';

const INPUT_TAG = /^(TextInput|InputUI|FormInput|CustomInput|PasswordInput|AuthInput)$/;
const HEAVY_STEPS = new Set(['filter', 'sort', 'flatMap', 'reduce']);
const LOGGER_OR_SETUP = /(^|\/)(setup|jest|scripts?|mocks?|__mocks__|.*logger)\.(ts|tsx|js|jsx)$/i;

const pathOf = (sf: SourceFile): string => sf.getFilePath().replace(/\\/g, '/');

/** <Context.Provider value={{ ... }}> sin useMemo, agravado si el archivo tiene un setInterval. */
function inlineContextValues(element: Opening, isHighFrequency: boolean): Fact[] {
  const tag = tagOf(element);
  if (!tag.endsWith('.Provider')) return [];
  return element.getAttributes().filter(Node.isJsxAttribute).flatMap((attribute) => {
    const value = attribute.getInitializer();
    const expression = Node.isJsxExpression(value) ? value.getExpression() : undefined;
    const isInline = Node.isObjectLiteralExpression(expression) || Node.isArrayLiteralExpression(expression);
    if (attribute.getNameNode().getText() !== 'value' || !isInline) return [];
    return [factAt(isHighFrequency ? 'high-freq-context' : 'inline-context-value', attribute, tag)];
  });
}

/** Pantallas o modales con dos o más campos de texto sin KeyboardAvoidingView / KeyboardAware*. */
function coveredInputs(sf: SourceFile): Fact[] {
  if (!/(Screen|Modal)\.(tsx|jsx?)$/i.test(pathOf(sf))) return [];
  const inputs = openingsOf(sf).filter((element) => INPUT_TAG.test(tagOf(element)));
  const avoidsKeyboard = /KeyboardAvoidingView|KeyboardAware|BottomSheetTextInput/i.test(sf.getFullText());
  return inputs.length < 2 || avoidsKeyboard ? [] : [factAt('missing-keyboard-avoiding', inputs[0], String(inputs.length))];
}

/** Animated.timing / Animated.spring sin useNativeDriver. */
function jsDrivenAnimations(call: CallExpression, callee: string): Fact[] {
  if (callee !== 'Animated.timing' && callee !== 'Animated.spring') return [];
  const config = call.getArguments()[1];
  const isJsDriven = Node.isObjectLiteralExpression(config) && !config.getProperty('useNativeDriver')
    && !config.getProperties().some(Node.isSpreadAssignment);
  return isJsDriven ? [factAt('animated-js-driver', call, callee)] : [];
}

const debugLogs = (call: CallExpression, callee: string): Fact[] =>
  callee === 'console.log' || callee === 'console.debug' ? [factAt('console-in-prod', call, callee)] : [];

/** ¿Se recalcula en cada render? Dentro de useMemo, useCallback o useEffect no. */
function runsOnRender(call: CallExpression): boolean {
  const jsx = call.getFirstAncestorByKind(SyntaxKind.JsxExpression);
  if (!jsx || enclosingFunction(call) !== enclosingFunction(jsx)) return false;
  const isMemoized = call.getAncestors().some((ancestor) =>
    Node.isCallExpression(ancestor) && /^(React\.)?(useMemo|useCallback|useEffect)$/.test(ancestor.getExpression().getText()));
  return !isMemoized;
}

/** Cadenas `.filter().map()` o `.sort().map()` directamente en JSX. */
function heavyChains(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  const receiver = Node.isPropertyAccessExpression(callee) && callee.getName() === 'map' ? callee.getExpression() : undefined;
  const step = Node.isCallExpression(receiver) ? receiver.getExpression() : undefined;
  if (!Node.isPropertyAccessExpression(step) || !HEAVY_STEPS.has(step.getName())) return [];
  const list = step.getExpression();
  if (isFixedList(list) || !runsOnRender(call)) return [];
  return [factAt('heavy-render-compute', call, shorten(`${list.getText()}.${step.getName()}().map()`))];
}

/** Cuellos de botella de rendimiento y fluidez (60fps). */
export function renderCostFacts(sf: SourceFile): Fact[] {
  const hasJsx = mayContainJsx(sf);
  const timed = new Set<Node | undefined>(nodesOf(sf, SyntaxKind.CallExpression)
    .filter(c => /^(window\.|globalThis\.)?setInterval$/.test(c.getExpression().getText()))
    .flatMap(c => c.getAncestors().filter(isFunctionNode)));
  const markup = hasJsx ? [...openingsOf(sf).flatMap((element) => inlineContextValues(element, timed.has(enclosingFunction(element)))), ...coveredInputs(sf)] : [];
  return [...markup, ...checkCalls(sf, [
    jsDrivenAnimations,
    ...(LOGGER_OR_SETUP.test(pathOf(sf)) ? [] : [debugLogs]),
    ...(hasJsx ? [heavyChains] : []),
  ])];
}
