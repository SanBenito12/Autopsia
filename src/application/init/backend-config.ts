import * as path from 'path';
import { AutopsiaConfig, ContractConfig, LayerConfig } from '../../domain/types';
import { t } from '../../shared/i18n';
import { ProjectFolder } from '../ports';
import { detectPackageJsonDataAccess, installedPackages } from './data-access';
import { compositionOf, directionsOf, extendPresentation, FolderLayer, layersFrom, patternsOf, SHARED_FOLDERS } from './folder-layers';
import { detectLayers } from './layer-detection';
import { buildConfig, LAYERED_DIRECTIONS, withDirections } from './layered-config';

/** Frameworks cuyas rutas sabe leer el motor. */
const READABLE = ['hono', '@hono/zod-openapi', 'express'];
const FRAMEWORKS = [...READABLE, 'fastify', 'koa', '@nestjs/core', '@nestjs/common', 'elysia', 'h3', '@hapi/hapi', '@trpc/server'];

interface BackendLayer extends FolderLayer {
  /** `users.controller.ts` o `controller.ts` dentro de una carpeta por módulo */
  suffixes: string[];
  /** Archivos sueltos en la raíz del código: `src/env.ts` */
  loose?: string[];
}

/** Lo que está fuera de `src/` y prepara o acompaña a la API: semillas, migraciones, scripts. */
const TOOLING_FOLDERS = ['prisma', 'scripts', 'seeds', 'migrations', 'drizzle', 'test', 'tests'];

const LAYERS: BackendLayer[] = [
  { name: 'routes', folders: ['routes', 'routers', 'router', 'controllers', 'handlers', 'endpoints', 'api'],
    suffixes: ['route', 'routes', 'router', 'controller', 'controllers', 'handler', 'handlers', 'gateway', 'resolver'],
    allowed: ['middleware', 'services', 'schemas', 'domain', 'shared'] },
  { name: 'jobs', folders: ['jobs', 'workers', 'queues', 'cron', 'tasks', 'consumers', 'subscribers', 'listeners', 'processors'],
    suffixes: ['job', 'worker', 'cron', 'processor', 'listener', 'consumer', 'scheduler', 'subscriber'],
    allowed: ['services', 'schemas', 'domain', 'shared'] },
  { name: 'middleware', folders: ['middleware', 'middlewares', 'guards', 'interceptors', 'filters', 'pipes', 'decorators', 'strategies'],
    suffixes: ['middleware', 'guard', 'interceptor', 'filter', 'pipe', 'decorator', 'strategy'],
    allowed: ['services', 'schemas', 'domain', 'shared'] },
  { name: 'services', folders: ['services', 'application', 'usecases', 'use-cases', 'providers', 'integrations', 'clients'],
    suffixes: ['service', 'services', 'usecase', 'use-case', 'provider', 'loader', 'helper', 'helpers', 'util', 'utils', 'client', 'queue'],
    allowed: ['repositories', 'database', 'schemas', 'domain', 'shared'] },
  { name: 'repositories', folders: ['repositories', 'repository', 'data', 'persistence', 'infrastructure', 'infra'], suffixes: ['repository', 'repo'],
    allowed: ['database', 'schemas', 'domain', 'shared'] },
  { name: 'database', folders: ['db', 'database', 'prisma', 'drizzle', 'models'], suffixes: ['model', 'entity'], allowed: ['domain', 'shared'] },
  // drizzle-zod crea los esquemas a partir de las tablas.
  { name: 'schemas', folders: ['schemas', 'schema', 'validators', 'validations', 'dto', 'dtos'], suffixes: [
    'schema', 'schemas', 'dto', 'validator', 'validation', 'interface', 'interfaces', 'type', 'types', 'enum', 'enums',
    'constant', 'constants', 'event', 'events', 'mapper', 'mappers'],
    allowed: ['database', 'domain', 'shared'] },
  { name: 'domain', folders: ['domain', 'core', 'entities'], suffixes: [], allowed: [] },
  { name: 'shared', folders: SHARED_FOLDERS, suffixes: [], loose: ['env', 'logger', 'errors', 'bindings', 'context'], allowed: [] },
];
const COMPOSITION = { folders: ['app', 'di', 'loaders', 'bootstrap'], entry: /^(app|main|index|server|worker|instrument)(\.module)?\.[cm]?[jt]sx?$/i };
const HTTP_FOLDERS = ['http', ...LAYERS.filter(({ name }) => ['routes', 'middleware', 'schemas'].includes(name)).flatMap(({ folders }) => folders)];
/** Quién puede encargarse de los datos: sin ninguno, prohibírselo a las rutas no les dejaría un camino correcto. */
const DATA_OWNERS = ['services', 'repositories'];

export const isBackend = (project: ProjectFolder): boolean => {
  const installed = installedPackages(project);
  return FRAMEWORKS.some((name) => installed.has(name));
};

const sourcePrefix = (project: ProjectFolder): string => project.isDirectory('src') ? 'src/' : '';

/** Archivos de una carpeta y sus subcarpetas, con la ruta desde ella: `v1/service.ts`. */
const filesUnder = (project: ProjectFolder, folder: string): string[] => [
  ...project.files(folder),
  ...project.folders(folder).flatMap((name) => filesUnder(project, `${folder}/${name}`).map((file) => `${name}/${file}`)),
];

/** Un handler de Nest atiende eventos, no peticiones: es lógica del módulo. */
const NEST_HANDLERS = ['handler', 'handlers'];

/** Cómo aparece un sufijo en la carpeta: `users.service.ts`, `service.ts` o `v1/service.ts`. La extensión evita confundirlo con `users.service.interface.ts`. */
function suffixPatterns(files: string[], suffix: string): string[] {
  const extensions = [...new Set(files.map((file) => path.extname(file)).filter((extension) => /^\.[cm]?[jt]sx?$/.test(extension)))];
  return extensions.flatMap((extension) => {
    const name = suffix + extension;
    return [
      ...(files.some((file) => file.endsWith(`.${name}`)) ? [`*.${name}`] : []),
      ...(files.includes(name) ? [name] : []),
      ...(files.some((file) => file.endsWith(`/${name}`)) ? [`*/${name}`] : []),
    ];
  });
}

/** Proyectos por módulos (`users/users.service.ts`): la capa la dice el nombre del archivo. */
function addModules(project: ProjectFolder, prefix: string, layers: LayerConfig[]): LayerConfig[] {
  const known = new Set([...LAYERS.flatMap(({ folders }) => folders), ...COMPOSITION.folders, 'node_modules', 'test', 'tests']);
  const modules = project.folders(prefix.slice(0, -1)).filter((name) => prefix !== '' && !known.has(name));
  const patternsFor = (suffixes: string[]) => modules.flatMap((folder) => {
    const files = filesUnder(project, prefix + folder);
    return suffixes.flatMap((suffix) => suffixPatterns(files, suffix).map((pattern) => `${prefix}${folder}/${pattern}`));
  });
  const isNest = installedPackages(project).has('@nestjs/core');
  const named = LAYERS.flatMap(({ name, suffixes }) => {
    const own = isNest ? suffixes.filter((suffix) => !NEST_HANDLERS.includes(suffix)) : suffixes;
    const handlers = isNest && name === 'services' ? NEST_HANDLERS : [];
    const patterns = [...(layers.find((layer) => layer.name === name)?.patterns ?? []), ...patternsFor([...own, ...handlers])];
    return patterns.length > 0 ? [{ name, patterns }] : [];
  });
  const wiring = isNest ? patternsFor(['module']) : [];
  return wiring.length > 0 ? [...named, { name: 'composition', patterns: wiring }] : named;
}

/** API pequeña con todo en la raíz: `src/routes.ts`, `src/db.ts`, `src/env.ts`. */
function addLooseFiles(project: ProjectFolder, prefix: string, layers: LayerConfig[]): LayerConfig[] {
  const files = project.files(prefix.slice(0, -1)).filter((name) => /^[^.].*\.[cm]?[jt]s$/.test(name) && !/\.(test|spec|config)\./.test(name));
  return LAYERS.flatMap(({ name, folders, suffixes, loose = [] }) => {
    const names = new Set([...folders, ...suffixes, ...loose]);
    const own = files.filter((file) => names.has(file.split('.').slice(-2)[0]));
    const layer = layers.find((other) => other.name === name);
    if (own.length === 0) return layer ? [layer] : [];
    return [{ name, ...layer, files: own.map((file) => prefix + file) }];
  });
}

/** `lib/create-app.ts` monta la aplicación con su middleware: es la plantilla habitual de Hono. */
const buildsAppInShared = (project: ProjectFolder, prefix: string): boolean =>
  SHARED_FOLDERS.some((folder) => project.files(prefix + folder).some((name) => /^create-?(app|router|hono)\./i.test(name)));

/** Sin servicios, las rutas usan lo siguiente que haya: repositorios o, si no, la base de datos. */
function directionsFor(names: string[], sharedBuildsApp: boolean): Record<string, string[]> {
  const directions = directionsOf(LAYERS);
  if (sharedBuildsApp) directions.shared = ['middleware'];
  if (names.includes('services')) return directions;
  const next = names.includes('repositories') ? 'repositories' : 'database';
  return { ...directions, routes: [...directions.routes, next], jobs: [...directions.jobs, next], middleware: [...directions.middleware, next] };
}

/** Lo mínimo que se le pide a cualquier API. */
function defaultContracts(project: ProjectFolder): ContractConfig[] | undefined {
  const installed = installedPackages(project);
  return READABLE.some((name) => installed.has(name)) ? [{ name: t('init.contractInput'), validates: ['body'] }] : undefined;
}

function layeredBackend(project: ProjectFolder, prefix: string): Pick<AutopsiaConfig, 'layers' | 'noDirectDataAccessIn'> {
  const own = buildConfig(detectLayers(project), project).layers;
  const useCases = patternsOf(project, prefix, ['application', 'usecases', 'use-cases']);
  const layers = extendPresentation(own, patternsOf(project, prefix, HTTP_FOLDERS));
  const all = [...layers, ...(useCases.length > 0 ? [{ name: 'application', patterns: useCases }] : []), ...compositionOf(project, prefix, COMPOSITION)];
  return {
    layers: withDirections(all, LAYERED_DIRECTIONS),
    noDirectDataAccessIn: layers.some((layer) => layer.name === 'presentation') ? ['presentation'] : [],
  };
}

/** Los módulos de Nest y lo que rodea a la API conectan piezas: son composición, no una capa más. */
function joinComposition(project: ProjectFolder, prefix: string, layers: LayerConfig[]): LayerConfig[] {
  const wiring = layers.find((layer) => layer.name === 'composition')?.patterns ?? [];
  const [entry] = compositionOf(project, prefix, COMPOSITION);
  const outside = prefix ? patternsOf(project, '', TOOLING_FOLDERS).map((pattern) => `./${pattern}`) : [];
  const patterns = [...(entry?.patterns ?? []), ...wiring, ...outside];
  const others = layers.filter((layer) => layer.name !== 'composition');
  if (!entry && patterns.length === 0) return others;
  return [...others, { name: 'composition', ...(patterns.length > 0 && { patterns }), ...(entry?.files && { files: entry.files }) }];
}

function folderBackend(project: ProjectFolder, prefix: string): Pick<AutopsiaConfig, 'layers' | 'noDirectDataAccessIn'> | undefined {
  const named = addModules(project, prefix, layersFrom(project, prefix, LAYERS));
  const layers = addLooseFiles(project, prefix, named);
  const all = joinComposition(project, prefix, [...layers, ...named.filter((layer) => layer.name === 'composition')]);
  if (all.length === 0) return undefined;
  const names = layers.map((layer) => layer.name);
  const { domainForbidden } = detectPackageJsonDataAccess(project);
  const directed = withDirections(all, directionsFor(names, buildsAppInShared(project, prefix)));
  return {
    layers: directed.map((layer) => layer.name === 'domain' ? { ...layer, forbiddenExternal: domainForbidden } : layer),
    noDirectDataAccessIn: names.includes('routes') && DATA_OWNERS.some((owner) => names.includes(owner)) ? ['routes'] : [],
  };
}

/** API por capas reales si hay domain; si no, por carpetas (routes, services, db…) o por módulos. */
export function buildBackendConfig(project: ProjectFolder): AutopsiaConfig {
  const prefix = sourcePrefix(project);
  const hasDomain = detectLayers(project).some((layer) => layer.name === 'domain');
  const found = hasDomain ? layeredBackend(project, prefix) : folderBackend(project, prefix);
  const contracts = defaultContracts(project);
  return { ...buildConfig([], project), ...found, ...(contracts && { contracts }) };
}
