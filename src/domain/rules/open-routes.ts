import { includesRule } from '../ignores';
import { AutopsiaConfig, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { PublishedRoute, publishedRoutes } from './contracts';
import { matchesPath } from './route-path';

const RULE = 'release-ready';
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Cómo se suele llamar a lo que comprueba quién hace la petición. */
export const GUARD_NAME = /auth(?!or)|session|jwt|bearer|protect|guard|require_?(user|admin|role|login)|current_?user|verify_?(token|signature)|permission|api_?key|signature|webhook/i;
/** Se llaman sin sesión por definición: entrar, registrarse, recuperar la cuenta, avisos de terceros… */
const PUBLIC_PATH = /\/(auth|log-?in|log-?out|sign-?(in|up|out)|register|registro|refresh|forgot\w*|reset\w*|verify\w*|otp|social|oauth\w*|sso|resend\w*|callback|webhooks?|health\w*|contact\w*|contacto|newsletter|subscribe|csp-report|revalidate|cron|draft|rpc|trpc|graphql)(\/|$|-)/i;

/** `attachUser`, `loadAccount`: dejan apuntado quién llama, aunque su nombre no diga que lo comprueban. */
const LOADS_USER = /^(set|load|attach|get|fetch|with|populate|resolve|current|deserialize|extract|parse)\w*(user|identity|account|member)|passport|identify/i;

const crosses = ({ middleware, fullPath }: PublishedRoute, pattern: RegExp): boolean =>
  middleware.some(({ path, names }) => matchesPath(path, fullPath) && names.some((name) => pattern.test(name)));

const isGuarded = (route: PublishedRoute): boolean => crosses(route, GUARD_NAME);

/** `modules/auth/routes.ts`: lo que hay ahí se usa antes de tener sesión. */
const isAuthModule = ({ file }: PublishedRoute): boolean => /(^|[\\/])auth(entication)?[\\/.]/i.test(file);

const label = ({ method, fullPath }: PublishedRoute): string => `${method} ${fullPath}`;

/**
 * Rutas que cambian datos sin preguntar quién llama. Si ninguna ruta del
 * proyecto pide sesión, se dice una sola vez en lugar de repetirlo en todas.
 */
export function checkOpenRoutes(nodes: FileNode[]): Violation[] {
  const routes = publishedRoutes(nodes);
  const guards = routes.filter(isGuarded).length;
  /** Lee el usuario sin que nadie lo haya comprobado: solo se afirma si en las demás rutas sí se ve quién lo hace. */
  const trustsNobody = (route: PublishedRoute): boolean => !!route.readsUser && (guards === 0 || crosses(route, LOADS_USER));
  const open = routes.filter((route) => WRITES.has(route.method) && !route.checksCaller && !trustsNobody(route) && !route.isPublic && !PUBLIC_PATH.test(route.fullPath) && !isAuthModule(route) && !isGuarded(route));
  if (open.length === 0) return [];
  const report = (route: PublishedRoute, message: { code: 'rule.openRoute' | 'rule.openApi'; params: Record<string, string | number> }): Violation => toViolation({
    rule: RULE,
    file: route.file,
    line: route.line,
    confidence: 'probable',
    message,
    detail: { code: `${message.code}Hint`, params: {} },
    isSuppressed: includesRule(route.suppressedRules, RULE),
  });
  const hasGuards = guards > 0 || routes.some((route) => route.checksCaller || route.readsUser);
  if (!hasGuards) return [report(open[0], { code: 'rule.openApi', params: { p0: label(open[0]), p1: open.length } })];
  return open.map((route) => report(route, { code: 'rule.openRoute', params: { p0: label(route) } }));
}

/** Guarda o cambia datos con un cuerpo que nadie comprobó. Si el proyecto ya lo exige con un contrato, avisa el contrato. */
export function checkUnvalidatedBodies(nodes: FileNode[], { contracts = [] }: AutopsiaConfig): Violation[] {
  if (contracts.some(({ validates = [] }) => validates.includes('body'))) return [];
  return publishedRoutes(nodes).filter((route) => WRITES.has(route.method) && route.unvalidated.includes('body')).map((route) => toViolation({
    rule: RULE,
    file: route.file,
    line: route.line,
    confidence: 'probable',
    message: { code: 'rule.unvalidatedBody', params: { p0: label(route) } },
    detail: { code: 'rule.unvalidatedBodyHint', params: {} },
    isSuppressed: includesRule(route.suppressedRules, RULE),
  }));
}

/** `app.use(cors())` después de una ruta no la cubre: en Hono y Express manda el orden. */
export function checkLateMiddleware(nodes: FileNode[]): Violation[] {
  return nodes.flatMap(({ path: file, routes = [] }) => routes.filter(({ missed }) => missed?.length).map((route) => toViolation({
    rule: RULE,
    file,
    line: route.line,
    confidence: 'probable',
    message: { code: 'rule.lateMiddleware', params: { p0: `${route.method} ${route.path}`, p1: route.missed?.join(', ') ?? '' } },
    detail: { code: 'rule.lateMiddlewareHint', params: {} },
    isSuppressed: includesRule(route.suppressedRules, RULE),
  })));
}
