import { includesRule } from '../ignores';
import { AutopsiaConfig, ContractConfig, FileNode, MiddlewareUse, MountEvidence, RouteEvidence, RouterId, Violation } from '../types';
import { toViolation } from '../violation';
import { joinPath, matchesPath } from './route-path';

const RULE = 'contracts';

/** Una forma de llegar a un router: con qué prefijo y qué middleware se ha cruzado antes. */
interface Reach {
  prefix: string;
  middleware: MiddlewareUse[];
}

export interface PublishedRoute extends RouteEvidence {
  file: string;
  /** Ruta completa, con los prefijos de los routers que la contienen */
  fullPath: string;
}

type Mounts = Map<RouterId, MountEvidence[]>;

const under = (prefix: string, uses: MiddlewareUse[]): MiddlewareUse[] =>
  uses.map(({ path, names }) => ({ path: joinPath(prefix, path), names }));

function mountsByTarget(nodes: FileNode[]): Mounts {
  const mounts: Mounts = new Map();
  for (const mount of nodes.flatMap((node) => node.mounts ?? [])) {
    mounts.set(mount.target, [...(mounts.get(mount.target) ?? []), mount]);
  }
  return mounts;
}

/** Un router que nadie monta es la aplicación misma. */
function reachesOf(router: RouterId, mounts: Mounts, visited: RouterId[] = []): Reach[] {
  const parents = (mounts.get(router) ?? []).filter((mount) => !visited.includes(mount.router));
  if (parents.length === 0) return [{ prefix: '/', middleware: [] }];
  return parents.flatMap((mount) => reachesOf(mount.router, mounts, [...visited, router]).map((outer) => ({
    prefix: joinPath(outer.prefix, mount.path),
    middleware: [...outer.middleware, ...under(outer.prefix, mount.middleware)],
  })));
}

const isNest = ({ router }: RouteEvidence): boolean => router.startsWith('nest');

/** Todas las rutas tal y como se publican. Una montada en dos sitios aparece dos veces. */
export function publishedRoutes(nodes: FileNode[]): PublishedRoute[] {
  const mounts = mountsByTarget(nodes);
  const guards = nodes.flatMap(({ nest }) => nest?.guards ?? []);
  const hasPipe = nodes.some(({ nest }) => nest?.validates);
  const published = nodes.flatMap(({ path: file, routes = [] }) => routes.flatMap((route) =>
    reachesOf(route.router, mounts).map(({ prefix, middleware }) => ({
      ...route,
      file,
      fullPath: joinPath(prefix, route.path),
      middleware: [...(isNest(route) && guards.length > 0 ? [{ path: '/*', names: guards }] : []), ...middleware, ...under(prefix, route.middleware)],
      unvalidated: hasPipe ? route.unvalidated : [...route.unvalidated, ...(route.described ?? [])],
    }))));
  // Un proyecto con varios arranques monta el mismo módulo varias veces: sigue siendo una ruta.
  return [...new Map(published.map((route) => [JSON.stringify([route.file, route.line, route.method, route.fullPath, route.middleware]), route])).values()];
}

export function isBound({ routes = ['*'], except = [] }: ContractConfig, { fullPath }: PublishedRoute): boolean {
  const matches = (pattern: string) => matchesPath(pattern, fullPath);
  return routes.some(matches) && !except.some(matches);
}

function breaches(contract: ContractConfig, route: PublishedRoute): Violation[] {
  const report = (code: 'rule.contractInput' | 'rule.contractMiddleware', what: string[]): Violation[] => what.length === 0 ? [] : [toViolation({
    rule: RULE,
    file: route.file,
    line: route.line,
    message: { code, params: { p0: `${route.method} ${route.fullPath}`, p1: what.join(', '), p2: contract.name } },
    detail: { code: `${code}Hint`, params: {} },
    isSuppressed: includesRule(route.suppressedRules, RULE),
  })];
  const crossed = new Set(route.middleware.filter(({ path }) => matchesPath(path, route.fullPath)).flatMap(({ names }) => names));
  return [
    ...report('rule.contractInput', (contract.validates ?? []).filter((source) => route.unvalidated.includes(source))),
    ...report('rule.contractMiddleware', (contract.uses ?? []).filter((name) => !crossed.has(name))),
  ];
}

/** Regla — Lo que el proyecto promete sobre sus rutas: validar lo que reciben, pasar por la sesión… */
export function checkContracts(nodes: FileNode[], { contracts = [] }: AutopsiaConfig): Violation[] {
  if (contracts.length === 0) return [];
  const routes = publishedRoutes(nodes);
  return contracts.flatMap((contract) => routes.filter((route) => isBound(contract, route)).flatMap((route) => breaches(contract, route)));
}
