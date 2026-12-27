import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, definitionsOf, Fact, factAt, inlineCallback, isEffect, isEmptyFunction, isGuardedByCatch, nodesOf, shorten } from './ast';
import { effectRaces } from './effect-race';
import { fetchResponseFacts } from './fetch-response';
import { isFixedList } from './fixed-list';
import { stuckLoadingFacts } from './stuck-loading';

/** Direcciones locales y espacios de nombres XML: ahí http:// no viaja por la red. */
const CLEARTEXT_URL = /^http:\/\/(?!localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.|0\.0\.0\.0|schemas\.|www\.w3\.org)[\w[]/i;
const SENSITIVE_KEY = /token|refresh|password|secret|jwt|credential/i;

/**
 * Formatos de credenciales reconocibles. Los prefijos se arman por partes para
 * que los escáneres de secretos no marquen este mismo archivo.
 */
const SECRET_FORMATS = [
  `${['AI', 'za', 'Sy'].join('')}[A-Za-z0-9_-]{30,}`,
  `${['sk', 'live'].join('_')}_[A-Za-z0-9]{20,}`,
  `${['rk', 'live'].join('_')}_[A-Za-z0-9]{20,}`,
  'eyJ[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{20,}',
  `${['AK', 'IA'].join('')}[A-Z0-9]{16}`,
  `${['gh', '[pousr]'].join('')}_[A-Za-z0-9]{36,}`,
  `${['sk', '(ant|proj)'].join('-')}-[A-Za-z0-9_-]{20,}`,
  `${['xox', '[baprs]'].join('')}-[A-Za-z0-9-]{10,}`,
];
const HARDCODED_SECRET = new RegExp(`^(${SECRET_FORMATS.join('|')})$|^-----BEGIN [A-Z ]*PRIVATE KEY-----`);

const asyncEffects = (call: CallExpression, callee: string): Fact[] =>
  isEffect(callee) && inlineCallback(call)?.isAsync() ? [factAt('async-use-effect', call, 'useEffect(async () => …)')] : [];

/** JSON.parse(JSON.stringify(x)) clona un valor propio: no hay texto externo que pueda venir corrupto. */
function unguardedParses(call: CallExpression, callee: string): Fact[] {
  if (callee !== 'JSON.parse') return [];
  const isClone = /^JSON\.stringify\(/.test(call.getArguments()[0]?.getText() ?? '');
  return isClone || isGuardedByCatch(call) ? [] : [factAt('unsafe-json-parse', call, 'JSON.parse()')];
}

/** Copia propia: `const copy = [...items]`, `items.slice()`, `items.filter()`, `Array.from()`. */
function isFreshArray(node: Node): boolean {
  return definitionsOf(node).some((definition) => {
    const value = Node.isVariableDeclaration(definition) ? definition.getInitializer() : undefined;
    if (!Node.isCallExpression(value)) return Node.isArrayLiteralExpression(value);
    return /\.(slice|filter|map|concat|flatMap)$|^Array\.from$|^Object\.(keys|values|entries)$/.test(value.getExpression().getText());
  });
}

/** Mutación in-place con .sort() / .reverse() sobre estado o props. */
function inPlaceMutations(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee) || !['sort', 'reverse'].includes(callee.getName())) return [];
  const target = callee.getExpression();
  const isShared = (Node.isIdentifier(target) || Node.isPropertyAccessExpression(target)) && !isFreshArray(target) && !isFixedList(target);
  return isShared ? [factAt('state-mutation', call, shorten(`${target.getText()}.${callee.getName()}()`))] : [];
}

/** Tokens o credenciales guardados en AsyncStorage sin cifrar. */
function plainTokens(call: CallExpression, callee: string): Fact[] {
  const key = callee === 'AsyncStorage.setItem' ? call.getArguments()[0]?.getText() ?? '' : '';
  return SENSITIVE_KEY.test(key) ? [factAt('insecure-token-storage', call, shorten(key))] : [];
}

/** Bloques catch sin código ni explicación: el error desaparece. */
function silentCatches(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.CatchClause)
    .filter((clause) => /^\{\s*\}$/.test(clause.getBlock().getText()))
    .map((clause) => factAt('silent-catch', clause, 'catch {}'));
}

/** `.catch(() => {})`: lo mismo que un catch vacío, pero en una promesa. */
const silentRejections = (call: CallExpression, callee: string): Fact[] =>
  callee.endsWith('.catch') && isEmptyFunction(call.getArguments()[0]) ? [factAt('silent-catch', call, '.catch(() => {})')] : [];

/** URLs http:// sin SSL (bloqueadas por iOS ATS / Android 9+) y credenciales en duro. */
function riskyLiterals(sf: SourceFile): Fact[] {
  const literals = [...nodesOf(sf, SyntaxKind.StringLiteral), ...nodesOf(sf, SyntaxKind.NoSubstitutionTemplateLiteral)];
  return literals.flatMap((literal) => {
    const value = literal.getLiteralValue();
    if (CLEARTEXT_URL.test(value)) return [factAt('cleartext-http', literal, shorten(value))];
    return HARDCODED_SECRET.test(value) ? [factAt('hardcoded-secret', literal, `${value.slice(0, 12)}…`)] : [];
  });
}

/** Seguridad en tiempo de ejecución y prevención de crashes. */
export const runtimeSafetyFacts = (sf: SourceFile): Fact[] => [
  ...checkCalls(sf, [asyncEffects, unguardedParses, inPlaceMutations, plainTokens, silentRejections]),
  ...silentCatches(sf),
  ...fetchResponseFacts(sf),
  ...stuckLoadingFacts(sf),
  ...riskyLiterals(sf),
  ...checkCalls(sf, [effectRaces]),
];
