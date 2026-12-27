import { AutopsiaConfig, LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { DetectedLayer, detectLayers, sourceRoot } from './layer-detection';
import { buildConfig, exampleConfig, LAYERED_DIRECTIONS, withDirections } from './layered-config';

/** Carpetas que se suman a una capa; `extends` solo si la capa ya existe por otro motivo. */
const EXTRA_FOLDERS: { layer: string; folders: string[]; extends?: boolean }[] = [
  { layer: 'application', folders: ['application', 'usecases', 'use-cases'] },
  { layer: 'presentation', folders: ['components', 'containers', 'hooks', 'navigation', 'stacks', 'theme', 'context', 'contexts', 'assets'] },
  { layer: 'domain', folders: ['constants', 'types'], extends: true },
  { layer: 'infrastructure', folders: ['api', 'clients', 'storage'] },
];

const SHARED_FOLDERS: Record<string, string[]> = {
  presentation: ['presentation', 'ui', 'screens', 'views', 'components', 'hooks', 'navigation', 'theme'],
  domain: ['domain', 'core'],
  data: ['data', 'repositories'],
  infrastructure: ['infrastructure', 'infra', 'services', 'api', 'clients', 'storage'],
  application: ['application', 'usecases', 'use-cases'],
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

/** Añade las carpetas de un ámbito: `src/` ('') o una feature (`features/auth/`). */
function addScope(project: ProjectFolder, scope: string, draft: LayerDraft): void {
  const root = sourceRoot(project);
  const present = filledFolders(project, `${root}/${scope}`.replace(/\/$/, ''));
  for (const { layer, folders, extends: isExtension } of EXTRA_FOLDERS) {
    for (const folder of folders.filter((name) => present.includes(name))) {
      if (!isExtension || draft.has(layer)) draft.add(layer, scope + folder);
    }
  }
  const configHome = ['infrastructure', 'data'].find((name) => draft.has(name));
  if (configHome && present.includes('config')) draft.add(configHome, `${scope}config`);
  if (scope === '' && present.includes('utils') && draft.has('presentation')) draft.add('presentation', 'utils');

  for (const name of filledFolders(project, `${root}/${scope}shared`)) {
    const layer = Object.keys(SHARED_FOLDERS).find((key) => SHARED_FOLDERS[key].includes(name.toLowerCase()));
    if (layer) draft.add(layer, `${scope}shared/${name}`);
  }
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
  const config = draft.layers.length > 0 || hasEntryFile ? buildConfig(draft.layers, project) : exampleConfig(project);
  return { ...config, layers: withDirections(hasEntryFile ? withEntryFile(config.layers) : config.layers, LAYERED_DIRECTIONS) };
}
