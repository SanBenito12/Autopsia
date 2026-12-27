import { AutopsiaConfig, LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { detectPackageJsonDataAccess } from './data-access';
import { compositionOf, directionsOf, extendPresentation, FolderLayer, layersFrom, patternsOf, SHARED_FOLDERS } from './folder-layers';
import { detectLayers } from './layer-detection';
import { buildConfig, exampleConfig, LAYERED_DIRECTIONS, withDirections } from './layered-config';
import { buildReactNativeConfig } from './react-native-config';

/** Carpetas habituales de React/Vite, Next y Remix. Las que no figuran aquí quedan pendientes. */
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
  { name: 'shared', folders: [...SHARED_FOLDERS, 'styles', 'theme', 'assets'], allowed: [] },
];
const COMPOSITION = {
  folders: ['app', 'routes', 'router', 'providers', 'di'],
  entry: /^(app|main|index|root|router|routes|entry([.-](client|server))?|middleware|proxy|instrumentation|setupTests)\.[cm]?[jt]sx?$/i,
};
/** En un proyecto con capas reales, la interfaz completa es una sola capa. */
const PRESENTATION_FOLDERS = ['pages', 'layouts', 'templates', 'widgets', 'styles', 'store', 'stores', 'state'];

/** Vite y CRA usan src/; Remix pone todo en app/; Next sin src/ usa la raíz. */
function sourcePrefix(project: ProjectFolder): string {
  if (project.folders('').includes('src')) return 'src/';
  return project.files('app').some((name) => /^root\.[jt]sx$/.test(name)) ? 'app/' : '';
}

/** Capas para una web organizada por carpetas (pages, components, hooks, services...). */
function detectWebLayers(project: ProjectFolder): LayerConfig[] {
  const prefix = sourcePrefix(project);
  const layers = [...layersFrom(project, prefix, FOLDER_LAYERS), ...compositionOf(project, prefix, COMPOSITION)];
  return withDirections(layers, directionsOf(FOLDER_LAYERS));
}

/** Completa una configuración por capas reales con las carpetas y entradas propias de la web. */
function addWebFolders(project: ProjectFolder, config: AutopsiaConfig): AutopsiaConfig {
  const prefix = sourcePrefix(project);
  const own = config.layers.filter((layer) => layer.name !== 'composition');
  const layers = extendPresentation(own, patternsOf(project, prefix, PRESENTATION_FOLDERS));
  return {
    ...config,
    layers: withDirections([...layers, ...compositionOf(project, prefix, COMPOSITION)], LAYERED_DIRECTIONS),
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
