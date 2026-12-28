import { CodeFact, CodeFactKind, Confidence, Severity, Violation } from './types';

/** Siempre falla o siempre expone algo: no depende de cómo se use el resto del código. */
const CONFIRMED: ReadonlySet<CodeFactKind> = new Set<CodeFactKind>([
  'raw-text', 'undeclared-package', 'missing-permission', 'missing-usage-text', 'promise-response',
  'conditional-hook', 'endless-effect', 'dead-island', 'async-client-component', 'debuggable-release', 'leaked-render', 'assignment-condition',
  'hardcoded-secret', 'guessable-secret', 'public-secret-env', 'open-cors',
  'empty-handler', 'placeholder-handler', 'inert-control', 'dev-url', 'debug-signing', 'test-only', 'looping-effect', 'lost-query', 'missing-handler',
  'promise-condition', 'skipped-pause', 'blank-callback', 'lost-response', 'swallowed-redirect', 'state-in-render', 'submit-reload',
  'sizeless-image', 'unprovided-service', 'dead-click', 'unthrown-error', 'awaited-list',
  'result-condition', 'repeated-key', 'uncalled-handler',
]);

/** Suele ser un fallo real, pero hace falta que alguien mire ese caso. */
const PROBABLE: ReadonlySet<CodeFactKind> = new Set<CodeFactKind>([
  'timer-leak', 'listener-leak', 'animation-leak', 'async-use-effect', 'stuck-loading', 'state-mutation', 'async-effect-race',
  'insecure-token-storage', 'cleartext-http', 'cleartext-http-web', 'unchecked-response', 'missing-env', 'missing-expo-env',
  'missing-key', 'floating-promise', 'async-iterator', 'async-promise-executor', 'mutated-state',
  'unsafe-html', 'dynamic-code', 'web-token-storage', 'open-post-message', 'weak-random', 'leaked-password',
  'sql-injection', 'command-injection', 'unverified-jwt', 'open-redirect', 'request-forgery', 'path-traversal',
  'test-tautology', 'test-swallowed', 'test-mocked-subject', 'unchecked-field', 'unchecked-nested',
  'coming-soon', 'undeclared-in-script', 'server-code-in-client', 'server-env-in-client', 'open-action', 'nested-list', 'missing-privacy',
  'text-sort', 'past-the-end', 'unwatched-return', 'whole-table', 'outside-transaction', 'random-key', 'stale-state',
  'frozen-input', 'expired-session', 'endless-session', 'exposed-cookie', 'weak-hash', 'plain-password', 'loose-tls',
  'leaked-stack', 'logged-secret', 'plain-store', 'missing-dependency', 'ignored-handler',
]);

/** La comprobación puede saber más que su tipo: `setInterval` en un efecto no es lo mismo que un `setTimeout`. */
export function confidenceOfFact({ kind, confidence }: CodeFact): Confidence {
  if (confidence) return confidence;
  if (CONFIRMED.has(kind)) return 'confirmed';
  return PROBABLE.has(kind) ? 'probable' : 'suggestion';
}

/** Un reporte anterior a la 0.9 no trae la certeza: se deduce de su severidad. */
export const confidenceOf = ({ confidence, severity }: Violation): Confidence =>
  confidence ?? (severity === 'error' ? 'confirmed' : 'probable');

/** Reglas hechas solo de sugerencias: si el proyecto las pone como error, es porque así lo decidió su equipo. */
const STYLE_RULES: ReadonlySet<string> = new Set([
  'scrollview-map', 'flatlist-performance', 'component-size', 'render-bottleneck', 'clean-code', 'unused-export',
]);

/** Quien guardó sus capas no quiere ciclos, aunque ese en concreto todavía funcione. */
const breaksLayers = (rule: string, confidence: Confidence): boolean => rule === 'circular-deps' && confidence === 'probable';

/** En las demás reglas, `error` solo frena lo confirmado. */
export const severityFor = (rule: string, level: Severity, confidence: Confidence): Severity =>
  level === 'error' && (confidence === 'confirmed' || STYLE_RULES.has(rule) || breaksLayers(rule, confidence)) ? 'error' : 'warning';

/** Con uno solo de estos, el proyecto no está listo. */
export const blocks = (violation: Violation): boolean =>
  !violation.suppressed && (violation.severity === 'error' || confidenceOf(violation) === 'confirmed');

/** Un círculo entre archivos que hoy funciona, o un test que no demuestra nada: conviene arreglarlos, pero no son un fallo de la app. */
const isNotAFault = ({ rule, diagnostic }: Violation): boolean => rule === 'test-quality' || diagnostic?.message.code === 'rule.cycle';

/** Probablemente es un fallo: no se puede decir «Listo» hasta que alguien lo mire. */
export const needsReview = (violation: Violation): boolean =>
  !violation.suppressed && !blocks(violation) && confidenceOf(violation) === 'probable' && !isNotAFault(violation);
