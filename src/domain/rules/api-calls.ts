import { includesRule } from '../ignores';
import { closest } from '../similar';
import { ApiCall, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { PublishedRoute, publishedRoutes } from './contracts';

const RULE = 'api-calls';

const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean);
const isOpen = (part: string): boolean => part.startsWith(':') || part === '*';
const isSame = (a: string, b: string): boolean => isOpen(a) || isOpen(b) || a === b;

/** Compara desde el final: la app puede tener el prefijo `/api` en su URL base, o añadirlo un proxy. */
function reaches(call: string[], route: string[]): boolean {
  if (route[route.length - 1] === '*') {
    const fixed = route.slice(0, -1);
    return fixed.length > 0 && fixed.every((part, index) => call[index] !== undefined && isSame(part, call[index]));
  }
  const shared = Math.min(call.length, route.length);
  if (shared === 0) return call.length === route.length;
  return Array.from({ length: shared }, (_, index) => index + 1).every((back) => isSame(call[call.length - back], route[route.length - back]));
}

/** Lo que la ruta tiene escrito fijo aparece igual en la llamada: es esa ruta y no otra con la misma forma. */
function isNamedBy(call: string[], route: string[]): boolean {
  const shared = Math.min(call.length, route.length);
  const [own, tail] = [call.slice(call.length - shared), route.slice(route.length - shared)];
  return tail.some((part) => !isOpen(part)) && tail.every((part, index) => isOpen(part) || part === own[index]);
}

/** La única ruta que se diferencia en una sola palabra: `/tasks/:id/complete` si se pidió `/tasks/:id/finish`. */
function oneWordAway(call: string[], routes: PublishedRoute[]): string | undefined {
  const near = routes.map(({ fullPath }) => fullPath).filter((path) => {
    const route = segmentsOf(path);
    return route.length === call.length && route.length > 1 && route.filter((part, index) => !isSame(part, call[index])).length === 1;
  });
  return new Set(near).size === 1 ? near[0] : undefined;
}

const accepts = (route: PublishedRoute, { method }: ApiCall): boolean =>
  method === '*' || route.method === 'ALL' || route.method === 'ON' || route.method === method || (method === 'HEAD' && route.method === 'GET');

interface Problem {
  code: 'rule.unknownEndpoint' | 'rule.wrongMethod';
  params: Record<string, string>;
  hint: { code: 'rule.unknownEndpointSimilar' | 'rule.unknownEndpointHint' | 'rule.wrongMethodHint'; params: Record<string, string> };
}

function problemOf(call: ApiCall, routes: PublishedRoute[]): Problem | undefined {
  const parts = segmentsOf(call.path);
  const matching = routes.filter((route) => reaches(parts, segmentsOf(route.fullPath)));
  const params = { p0: `${call.method === '*' ? '' : `${call.method} `}${call.path}` };
  if (matching.some((route) => accepts(route, call))) return undefined;
  const sameRoute = matching.filter((route) => isNamedBy(parts, segmentsOf(route.fullPath)));
  if (sameRoute.length > 0) {
    const methods = [...new Set(sameRoute.map((route) => route.method))].join(', ');
    return { code: 'rule.wrongMethod', params: { ...params, p1: methods }, hint: { code: 'rule.wrongMethodHint', params: {} } };
  }
  // Sin nada en común con este backend, lo más probable es que hable con otro servicio.
  const isOurs = routes.some((route) => segmentsOf(route.fullPath)[0] === parts[0]);
  if (matching.length > 0 && !isOurs) return undefined;
  const suggestion = oneWordAway(parts, routes) ?? closest(call.path, routes.map((route) => route.fullPath));
  if (suggestion) return { code: 'rule.unknownEndpoint', params, hint: { code: 'rule.unknownEndpointSimilar', params: { p0: suggestion } } };
  return isOurs ? { code: 'rule.unknownEndpoint', params, hint: { code: 'rule.unknownEndpointHint', params: {} } } : undefined;
}

/** Dominio que solo se conoce al ejecutar. */
export const UNKNOWN_ORIGIN = '?';

/** Dominios que con seguridad son este backend: al menos una petición encaja con una ruta suya. */
function ownOrigins(calls: ApiCall[], routes: PublishedRoute[], hasBackend: boolean): Set<string | undefined> {
  const fits = ({ path }: ApiCall): boolean => segmentsOf(path).filter((part) => !isOpen(part)).length > 1 &&
    routes.some((route) => segmentsOf(route.fullPath).length > 1 && reaches(segmentsOf(path), segmentsOf(route.fullPath)));
  // Si el proyecto dice cuál es su backend, `${API_URL}/…` apunta ahí mientras no se escriba otro dominio.
  return new Set([undefined, ...(hasBackend ? [UNKNOWN_ORIGIN] : []), ...calls.filter(({ origin }) => origin !== undefined).filter(fits).map(({ origin }) => origin)]);
}

/** La app pide una ruta que el backend no publica: responde 404 y la pantalla se queda vacía. */
export function checkApiCalls(nodes: FileNode[], backend: FileNode[]): Violation[] {
  const routes = [...publishedRoutes(nodes), ...publishedRoutes(backend)];
  if (routes.length === 0) return [];
  const origins = ownOrigins(nodes.flatMap(({ apiCalls = [] }) => apiCalls), routes, backend.length > 0);
  return nodes.flatMap(({ path: file, apiCalls = [] }) => apiCalls.filter(({ origin }) => origins.has(origin)).flatMap((call) => {
    const problem = problemOf(call, routes);
    if (!problem) return [];
    return [toViolation({
      rule: RULE,
      file,
      line: call.line,
      message: { code: problem.code, params: problem.params },
      detail: problem.hint,
      isSuppressed: includesRule(call.suppressedRules, RULE),
    })];
  }));
}
