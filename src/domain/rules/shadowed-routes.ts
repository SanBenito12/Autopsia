import { includesRule } from '../ignores';
import { FileNode, RouteEvidence, Violation } from '../types';
import { toViolation } from '../violation';

const RULE = 'broken-flow';
const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean);

/** `/:id` atiende también `/me`: con las mismas partes y un parámetro donde la otra tiene texto. */
function covers(earlier: string, later: string): boolean {
  const [general, specific] = [segmentsOf(earlier), segmentsOf(later)];
  if (general.length !== specific.length || earlier === later) return false;
  const isCovered = general.every((part, index) => part === specific[index] || part.startsWith(':'));
  return isCovered && general.some((part, index) => part.startsWith(':') && !specific[index].startsWith(':') && specific[index] !== '*');
}

const shares = (a: RouteEvidence, b: RouteEvidence): boolean =>
  a.router === b.router && (a.method === b.method || a.method === 'ALL');

/** Ruta que nunca se ejecuta porque otra, escrita antes, ya responde por ella. */
export function checkShadowedRoutes(nodes: FileNode[]): Violation[] {
  return nodes.flatMap(({ path: file, routes = [] }) => routes.flatMap((route, index) => {
    const blocker = routes.slice(0, index).find((earlier) => !earlier.isSelective && shares(earlier, route) && covers(earlier.path, route.path));
    if (!blocker) return [];
    return [toViolation({
      rule: RULE,
      file,
      line: route.line,
      message: { code: 'rule.shadowedRoute', params: { p0: `${route.method} ${route.path}`, p1: blocker.path, p2: blocker.line } },
      detail: { code: 'rule.shadowedRouteHint', params: { p0: route.path, p1: blocker.path } },
      isSuppressed: includesRule(route.suppressedRules, RULE),
    })];
  }));
}
