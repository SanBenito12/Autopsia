import { AutopsiaConfig, ContractConfig, LayerConfig } from '../../domain/types';
import { t } from '../../shared/i18n';
import { ProjectFolder } from '../ports';
import { detectPackageJsonDataAccess, installedPackages } from './data-access';
import { compositionOf, directionsOf, extendPresentation, FolderLayer, layersFrom, patternsOf, SHARED_FOLDERS } from './folder-layers';
import { detectLayers } from './layer-detection';
import { buildConfig, exampleConfig, LAYERED_DIRECTIONS, withDirections } from './layered-config';

/** Frameworks cuyas rutas sabe leer el motor. */
const READABLE = ['hono', '@hono/zod-openapi', 'express'];
const FRAMEWORKS = [...READABLE, 'fastify', 'koa', '@nestjs/core', '@nestjs/common', 'elysia', 'h3', '@hapi/hapi', '@trpc/server'];

interface BackendLayer extends FolderLayer {
  /** `users.controller.ts` o `controller.ts` dentro de una carpeta por módulo */
  suffixes: string[];
  /** Archivos sueltos en la raíz del código: `src/env.ts` */
  loose?: string[];
}

const LAYERS: BackendLayer[] = [
  { name: 'routes', folders: ['routes', 'routers', 'router', 'controllers', 'handlers', 'endpoints', 'api'],
    suffixes: ['route', 'routes', 'router', 'controller', 'controllers', 'handler', 'handlers'],
    allowed: ['middleware', 'services', 'schemas', 'domain', 'shared'] },
  { name: 'jobs', folders: ['jobs', 'workers', 'queues', 'cron', 'tasks', 'consumers', 'subscribers'], suffixes: ['job', 'worker', 'cron'],
    allowed: ['services', 'schemas', 'domain', 'shared'] },
  { name: 'middleware', folders: ['middleware', 'middlewares'], suffixes: ['middleware', 'guard', 'interceptor'],
    allowed: ['services', 'schemas', 'domain', 'shared'] },
  { name: 'services', folders: ['services', 'application', 'usecases', 'use-cases'], suffixes: ['service', 'services', 'usecase'],
    allowed: ['repositories', 'database', 'schemas', 'domain', 'shared'] },
  { name: 'repositories', folders: ['repositories', 'repository', 'data', 'persistence', 'infrastructure', 'infra'], suffixes: ['repository', 'repo'],
    allowed: ['database', 'schemas', 'domain', 'shared'] },
  { name: 'database', folders: ['db', 'database', 'prisma', 'drizzle', 'models'], suffixes: ['model', 'entity'], allowed: ['domain', 'shared'] },
  // drizzle-zod crea los esquemas a partir de las tablas.
  { name: 'schemas', folders: ['schemas', 'schema', 'validators', 'validations', 'dto', 'dtos'], suffixes: ['schema', 'schemas', 'dto', 'validator', 'validation'],
    allowed: ['database', 'domain', 'shared'] },
  { name: 'domain', folders: ['domain', 'core', 'entities'], suffixes: [], allowed: [] },
  { name: 'shared', folders: SHARED_FOLDERS, suffixes: [], loose: ['env', 'logger', 'errors', 'bindings', 'context'], allowed: [] },
];
const COMPOSITION = { folders: ['app', 'di', 'loaders', 'bootstrap'], entry: /^(app|main|index|server|worker|instrument)\.[cm]?[jt]sx?$/i };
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

/** Proyectos por módulos (`users/users.service.ts`): la capa la dice el nombre del archivo. */
function addModules(project: ProjectFolder, prefix: string, layers: LayerConfig[]): LayerConfig[] {
  const known = new Set([...LAYERS.flatMap(({ folders }) => folders), ...COMPOSITION.folders, 'node_modules', 'test', 'tests']);
  const modules = project.folders(prefix.slice(0, -1)).filter((name) => prefix !== '' && !known.has(name));
  return LAYERS.flatMap(({ name, suffixes }) => {
    const found = modules.flatMap((folder) => {
      const files = filesUnder(project, `${prefix}${folder}`);
      return suffixes.flatMap((suffix) => [
        ...(files.some((file) => file.includes(`.${suffix}.`)) ? [`${prefix}${folder}/*.${suffix}.*`] : []),
        ...(files.some((file) => file.startsWith(`${suffix}.`)) ? [`${prefix}${folder}/${suffix}.*`] : []),
        ...(files.some((file) => file.includes(`/${suffix}.`)) ? [`${prefix}${folder}/*/${suffix}.*`] : []),
      ]);
    });
    const patterns = [...(layers.find((layer) => layer.name === name)?.patterns ?? []), ...found];
    return patterns.length > 0 ? [{ name, patterns }] : [];
  });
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

function folderBackend(project: ProjectFolder, prefix: string): Pick<AutopsiaConfig, 'layers' | 'noDirectDataAccessIn'> | undefined {
  const layers = addLooseFiles(project, prefix, addModules(project, prefix, layersFrom(project, prefix, LAYERS)));
  const all = [...layers, ...compositionOf(project, prefix, COMPOSITION)];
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
  const base = found ? { ...buildConfig([], project), ...found } : exampleConfig(project);
  const contracts = defaultContracts(project);
  return {
    ...base,
    ...(contracts && { contracts }),
    // Un test que no comprueba nada da una seguridad falsa: en una API nueva debe frenar el CI.
    rules: { ...base.rules, 'test-quality': 'error' },
  };
}
