import { AutopsiaConfig, LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { detectPackageJsonDataAccess } from './data-access';
import { detectLayers } from './layer-detection';
import { buildConfig, exampleConfig, LAYERED_DIRECTIONS, withDirections } from './layered-config';
import { buildReactNativeConfig } from './react-native-config';

/** Carpetas habituales de React/Vite, Next y Remix. Las que no figuran aquí quedan pendientes. */
interface FolderLayer {
  name: string;
  folders: string[];
  allowed: string[];
}

const SHARED = ['shared', 'lib', 'utils', 'helpers', 'constants', 'types', 'config', 'i18n', 'locales', 'styles', 'theme', 'assets'];
const FOLDER_LAYERS: FolderLayer[] = [
  { name: 'pages', folders: ['pages', 'views', 'screens', 'layouts', 'templates'],
    allowed: ['features', 'components', 'hooks', 'application', 'services', 'domain', 'shared'] },
  { name: 'features', folders: ['features', 'modules'],
    allowed: ['components', 'hooks', 'application', 'services', 'domain', 'shared'] },
  { name: 'components', folders: ['components', 'ui', 'widgets'], allowed: ['hooks', 'domain', 'shared'] },
  { name: 'hooks', folders: ['hooks', 'context', 'contexts', 'store', 'stores', 'state'],
    allowed: ['application', 'services', 'domain', 'shared'] },
  { name: 'application', folders: ['application', 'usecases', 'use-cases'], allowed: ['domain'] },
  { name: 'services', folders: ['services', 'api', 'data', 'repositories', 'infrastructure', 'infra', 'clients'],
    allowed: ['domain', 'shared'] },
  { name: 'domain', folders: ['domain', 'core', 'entities', 'models'], allowed: [] },
  { name: 'shared', folders: SHARED, allowed: [] },
];
const COMPOSITION_FOLDERS = ['app', 'routes', 'router', 'providers', 'di'];
/** En un proyecto con capas reales, la interfaz completa es una sola capa. */
const PRESENTATION_FOLDERS = ['pages', 'layouts', 'templates', 'widgets', 'styles', 'store', 'stores', 'state'];
const ENTRY_FILE = /^(app|main|index|root|router|routes|entry([.-](client|server))?|middleware|proxy|instrumentation|setupTests)\.[cm]?[jt]sx?$/i;
const TOOL_CONFIG = /\.config\.[cm]?ts$/i;
const TEST_FILE = /\.(test|spec)\./i;

const SOURCE_FILE = /\.[cm]?[jt]sx?$/i;
const DIRECTIONS = Object.fromEntries(FOLDER_LAYERS.map(({ name, allowed }) => [name, allowed]));

/** Una carpeta con solo imágenes o vacía no es una capa. */
const hasSource = (project: ProjectFolder, folder: string): boolean =>
  project.files(folder).some((name) => SOURCE_FILE.test(name)) ||
  project.folders(folder).some((name) => hasSource(project, `${folder}/${name}`));

/** Vite y CRA usan src/; Remix pone todo en app/; Next sin src/ usa la raíz. */
function sourcePrefix(project: ProjectFolder): string {
  if (project.folders('').includes('src')) return 'src/';
  return project.files('app').some((name) => /^root\.[jt]sx$/.test(name)) ? 'app/' : '';
}

/** Patrones de las carpetas pedidas que existen y tienen código. */
const patternsOf = (project: ProjectFolder, prefix: string, folders: string[]): string[] =>
  folders.filter((folder) => hasSource(project, prefix + folder)).map((folder) => `${prefix}${folder}/*`);

function entryFiles(project: ProjectFolder, prefix: string): string[] {
  const isEntry = (name: string) => ENTRY_FILE.test(name) && !TEST_FILE.test(name);
  const inSource = prefix ? project.files(prefix.slice(0, -1)).filter(isEntry).map((name) => prefix + name) : [];
  return [...inSource, ...project.files('').filter((name) => isEntry(name) || TOOL_CONFIG.test(name))];
}

function composition(project: ProjectFolder, prefix: string): LayerConfig[] {
  const patterns = patternsOf(project, prefix, COMPOSITION_FOLDERS);
  const files = entryFiles(project, prefix);
  if (patterns.length + files.length === 0) return [];
  return [{ name: 'composition', ...(patterns.length > 0 && { patterns }), ...(files.length > 0 && { files }) }];
}

/** Capas para una web organizada por carpetas (pages, components, hooks, services...). */
function detectWebLayers(project: ProjectFolder): LayerConfig[] {
  const prefix = sourcePrefix(project);
  const layers = FOLDER_LAYERS
    .map(({ name, folders }): LayerConfig => ({ name, patterns: patternsOf(project, prefix, folders) }))
    .filter(({ patterns }) => patterns?.length);
  return withDirections([...layers, ...composition(project, prefix)], DIRECTIONS);
}

/** Suma las carpetas de interfaz a la capa de presentación, y la crea si aún no existe. */
function extendPresentation(layers: LayerConfig[], extra: string[]): LayerConfig[] {
  const current = layers.find((layer) => layer.name === 'presentation');
  if (!current) return extra.length > 0 ? [...layers, { name: 'presentation', patterns: extra }] : layers;
  const patterns = [...new Set([...(current.patterns ?? []), ...extra])];
  return layers.map((layer) => layer === current ? { ...layer, patterns } : layer);
}

/** Completa una configuración por capas reales con las carpetas y entradas propias de la web. */
function addWebFolders(project: ProjectFolder, config: AutopsiaConfig): AutopsiaConfig {
  const prefix = sourcePrefix(project);
  const own = config.layers.filter((layer) => layer.name !== 'composition');
  const layers = extendPresentation(own, patternsOf(project, prefix, PRESENTATION_FOLDERS));
  return {
    ...config,
    layers: withDirections([...layers, ...composition(project, prefix)], LAYERED_DIRECTIONS),
    noDirectDataAccessIn: layers.some((layer) => layer.name === 'presentation') ? ['presentation'] : [],
  };
}

/** Web por capas reales si hay domain; si no, por las carpetas habituales. */
export function buildWebConfig(project: ProjectFolder): AutopsiaConfig {
  if (detectLayers(project).some((layer) => layer.name === 'domain')) return addWebFolders(project, buildReactNativeConfig(project));
  const layers = detectWebLayers(project);
  if (layers.length === 0) return exampleConfig(project);
  const { domainForbidden } = detectPackageJsonDataAccess(project);
  return {
    ...buildConfig([], project),
    layers: layers.map((layer) => layer.name === 'domain' ? { ...layer, forbiddenExternal: domainForbidden } : layer),
    noDirectDataAccessIn: layers.map((layer) => layer.name).filter((name) => name === 'pages' || name === 'components'),
  };
}
