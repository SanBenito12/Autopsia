import { AutopsiaConfig, LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { extendPresentation } from './folder-layers';
import { DetectedLayer, detectLayers, sourceRoot } from './layer-detection';
import { buildConfig, LAYERED_DIRECTIONS, withDirections } from './layered-config';

/** Carpetas que se suman a una capa; `extends` solo si la capa ya existe por otro motivo. */
const EXTRA_FOLDERS: { layer: string; folders: string[]; extends?: boolean }[] = [
  { layer: 'application', folders: ['application', 'usecases', 'use-cases'] },
  { layer: 'presentation', folders: ['components', 'containers', 'hooks', 'navigation', 'stacks', 'theme', 'context', 'contexts', 'assets', 'store', 'stores', 'state', 'redux'] },
  { layer: 'domain', folders: ['constants', 'types'], extends: true },
  { layer: 'infrastructure', folders: ['api', 'clients', 'storage'] },
];
/** Lo usan todas las capas. Solo se separa si el proyecto no tiene un dominio donde ponerlo. */
const COMMON = 'shared';
const COMMON_FOLDERS = ['types', 'constants', 'utils', 'helpers', 'lib', 'i18n', 'locales', 'config', 'validators'];

const SHARED_FOLDERS: Record<string, string[]> = {
  presentation: ['presentation', 'ui', 'screens', 'views', 'components', 'hooks', 'navigation', 'theme'],
  domain: ['domain', 'core'],
  data: ['data', 'repositories'],
  infrastructure: ['infrastructure', 'infra', 'services', 'api', 'clients', 'storage'],
  application: ['application', 'usecases', 'use-cases'],
  [COMMON]: COMMON_FOLDERS,
};

/** Capas que se van completando con carpetas, en orden de aparición. */
class LayerDraft {
  constructor(readonly layers: DetectedLayer[]) {}

  has(name: string): boolean {
    return this.layers.some((layer) => layer.name === name);
  }

  add(name: string, folder: string): void {
    const found = this.layers.find((layer) => layer.name === name);
    if (!found) this.layers.push({ name, folders: [folder] });
    else if (!found.folders.includes(folder)) found.folders.push(folder);
  }

  /** Como `add`, si ninguna otra capa se quedó antes con la carpeta. */
  addNew(name: string, folder: string): void {
    if (!this.layers.some(({ folders }) => folders.includes(folder))) this.add(name, folder);
  }
}

/** Subcarpetas con contenido: una que solo guarda un .gitkeep no es una capa. */
function filledFolders(project: ProjectFolder, folder: string): string[] {
  return project.folders(folder).filter((name) => {
    const target = `${folder}/${name}`;
    const files = project.files(target);
    const isPlaceholder = files.length > 0 && files.every((file) => file.startsWith('.')) && project.folders(target).length === 0;
    return !isPlaceholder;
  });
}

/** Lo que comparten todas las capas, si no hay un dominio donde ponerlo. */
function addCommon(present: string[], scope: string, draft: LayerDraft): void {
  if (scope === '' && present.includes('utils') && draft.has('presentation')) draft.add('presentation', 'utils');
  if (draft.has('domain')) return;
  for (const folder of COMMON_FOLDERS.filter((name) => present.includes(name))) draft.addNew(COMMON, scope + folder);
}

/** `src/shared/components` va a su capa de siempre, y el resto a lo compartido. */
function addShared(project: ProjectFolder, root: string, scope: string, draft: LayerDraft): void {
  for (const name of filledFolders(project, `${root}/${scope}shared`)) {
    const layer = Object.keys(SHARED_FOLDERS).find((key) => SHARED_FOLDERS[key].includes(name.toLowerCase()));
    if (layer) draft.add(layer, `${scope}shared/${name}`);
  }
}

/** Añade las carpetas de un ámbito: `src/` ('') o una feature (`features/auth/`). */
function addScope(project: ProjectFolder, scope: string, draft: LayerDraft): void {
  const root = sourceRoot(project);
  const present = filledFolders(project, `${root}/${scope}`.replace(/\/$/, ''));
  for (const { layer, folders, extends: isExtension } of EXTRA_FOLDERS) {
    if (isExtension && !draft.has(layer)) continue;
    for (const folder of folders.filter((name) => present.includes(name))) draft.add(layer, scope + folder);
  }
  const configHome = ['infrastructure', 'data'].find((name) => draft.has(name));
  if (configHome && present.includes('config')) draft.add(configHome, `${scope}config`);
  addCommon(present, scope, draft);
  addShared(project, root, scope, draft);
}

const isScreenFile = (name: string): boolean => /\.[jt]sx$/.test(name);
const hasComponents = (project: ProjectFolder, folder: string): boolean =>
  project.files(folder).some(isScreenFile) || project.folders(folder).some((name) => hasComponents(project, `${folder}/${name}`));

/** Pantallas sueltas en la carpeta de su feature: `features/auth/LoginScreen.tsx`. */
function screenPatterns(project: ProjectFolder, features: string[], { layers }: LayerDraft): string[] {
  const root = sourceRoot(project);
  const isLoose = features.some((feature) => project.files(`${root}/${feature.slice(0, -1)}`).some(isScreenFile));
  const isMixed = layers.some(({ name, folders }) => name !== 'presentation' &&
    folders.some((folder) => /^(features|modules)\//.test(folder) && hasComponents(project, `${root}/${folder}`)));
  if (!isLoose || isMixed) return [];
  return [...new Set(features.map((feature) => `${root}/${feature.split('/')[0]}/*.tsx`))];
}

/** Todas las capas pueden usar lo compartido, y lo compartido, los servicios. */
function withCommon(layers: LayerConfig[]): LayerConfig[] {
  if (!layers.some(({ name }) => name === COMMON)) return layers;
  const services = layers.map(({ name }) => name).filter((name) => ['infrastructure', 'data', 'domain'].includes(name));
  return layers.map((layer) => layer.name === COMMON
    ? { ...layer, allowedDependencies: services }
    : { ...layer, allowedDependencies: [...new Set([...(layer.allowedDependencies ?? []), COMMON])] });
}

function withEntryFile(layers: LayerConfig[]): LayerConfig[] {
  const files = ['App.tsx'];
  return layers.some((layer) => layer.name === 'composition')
    ? layers.map((layer) => layer.name === 'composition' ? { ...layer, files } : layer)
    : [...layers, { name: 'composition', files }];
}

/** Explicit opt-in proposal; unknown shared folders never become a catch-all layer. */
export function buildReactNativeConfig(project: ProjectFolder): AutopsiaConfig {
  const draft = new LayerDraft(detectLayers(project));
  const source = sourceRoot(project);
  const features = ['features', 'modules'].flatMap((container) =>
    filledFolders(project, `${source}/${container}`).map((name) => `${container}/${name}/`));
  for (const scope of ['', ...features]) addScope(project, scope, draft);
  const present = filledFolders(project, source);
  for (const folder of ['app', 'di']) if (present.includes(folder)) draft.add('composition', folder);

  const hasEntryFile = project.isFile('App.tsx');
  const config = buildConfig(draft.layers, project);
  const layers = extendPresentation(config.layers, screenPatterns(project, features, draft));
  return { ...config, layers: withCommon(withDirections(hasEntryFile ? withEntryFile(layers) : layers, LAYERED_DIRECTIONS)) };
}
