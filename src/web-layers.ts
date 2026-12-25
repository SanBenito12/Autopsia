import * as fs from 'fs';
import * as path from 'path';
import { createPlatformResolver } from './platform';
import { AutopsiaConfig, LayerConfig } from './types';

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

const list = (dir: string): fs.Dirent[] => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [];
const directories = (dir: string): string[] => list(dir).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const SOURCE_FILE = /\.[cm]?[jt]sx?$/i;
/** Una carpeta con solo imágenes o vacía no es una capa. */
const hasSource = (dir: string): boolean =>
  list(dir).some((e) => e.isDirectory() ? hasSource(path.join(dir, e.name)) : SOURCE_FILE.test(e.name));
const sourceFolders = (dir: string): string[] => directories(dir).filter((name) => hasSource(path.join(dir, name)));
const files = (dir: string): string[] => list(dir).filter((e) => e.isFile()).map((e) => e.name).sort();

export const isWebProject = (root: string): boolean =>
  createPlatformResolver(root, { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] })('package.json').platform === 'web';

/** Vite y CRA usan src/; Remix pone todo en app/; Next sin src/ usa la raíz. */
function sourcePrefix(root: string): string {
  if (directories(root).includes('src')) return 'src/';
  return files(path.join(root, 'app')).some((name) => /^root\.[jt]sx$/.test(name)) ? 'app/' : '';
}

function entryFiles(root: string, prefix: string): string[] {
  const isEntry = (name: string) => ENTRY_FILE.test(name) && !TEST_FILE.test(name);
  const inSource = prefix ? files(path.join(root, prefix)).filter(isEntry).map((name) => prefix + name) : [];
  return [...inSource, ...files(root).filter((name) => isEntry(name) || TOOL_CONFIG.test(name))];
}

function composition(root: string, prefix: string): LayerConfig | undefined {
  const present = sourceFolders(path.join(root, prefix));
  const patterns = COMPOSITION_FOLDERS.filter((folder) => present.includes(folder)).map((folder) => `${prefix}${folder}/*`);
  const entries = entryFiles(root, prefix);
  if (patterns.length + entries.length === 0) return undefined;
  return { name: 'composition', ...(patterns.length > 0 && { patterns }), ...(entries.length > 0 && { files: entries }) };
}

/** Limita cada capa a las que existen; composición puede conectar todas. */
function withDirections(layers: LayerConfig[]): LayerConfig[] {
  const names = layers.map((layer) => layer.name);
  return layers.map((layer) => ({
    ...layer,
    allowedDependencies: layer.name === 'composition'
      ? names.filter((name) => name !== 'composition')
      : (layer.allowedDependencies ?? []).filter((name) => names.includes(name)),
  }));
}

/** Capas para una web organizada por carpetas (pages, components, hooks, services...). */
export function detectWebLayers(root: string): LayerConfig[] {
  const prefix = sourcePrefix(root);
  const present = sourceFolders(path.join(root, prefix));
  const layers: LayerConfig[] = FOLDER_LAYERS
    .map(({ name, folders, allowed }) => ({
      name,
      patterns: folders.filter((folder) => present.includes(folder)).map((folder) => `${prefix}${folder}/*`),
      allowedDependencies: allowed,
    }))
    .filter((layer) => layer.patterns.length > 0);
  const compositionLayer = composition(root, prefix);
  return withDirections(compositionLayer ? [...layers, compositionLayer] : layers);
}

/** Completa una configuración por capas reales con las carpetas y entradas propias de la web. */
export function addWebFolders(root: string, config: AutopsiaConfig): AutopsiaConfig {
  const prefix = sourcePrefix(root);
  const present = sourceFolders(path.join(root, prefix));
  const extra = PRESENTATION_FOLDERS.filter((folder) => present.includes(folder)).map((folder) => `${prefix}${folder}/*`);
  const layers = config.layers.filter((layer) => layer.name !== 'composition');
  const presentation = layers.find((layer) => layer.name === 'presentation');
  if (presentation) presentation.patterns = [...new Set([...(presentation.patterns ?? []), ...extra])];
  else if (extra.length > 0) layers.push({ name: 'presentation', patterns: extra, allowedDependencies: ['application', 'domain'] });
  const compositionLayer = composition(root, prefix);
  return {
    ...config,
    layers: withDirections(compositionLayer ? [...layers, compositionLayer] : layers),
    noDirectDataAccessIn: layers.some((layer) => layer.name === 'presentation') ? ['presentation'] : [],
  };
}
