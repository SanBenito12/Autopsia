import { LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';

/** Capa formada por carpetas con nombres habituales. */
export interface FolderLayer {
  name: string;
  folders: string[];
  allowed: string[];
}

export const SHARED_FOLDERS = ['shared', 'lib', 'utils', 'helpers', 'constants', 'types', 'config', 'i18n', 'locales'];
const TOOL_CONFIG = /\.config\.[cm]?ts$/i;
const TEST_FILE = /\.(test|spec)\./i;
const SOURCE_FILE = /\.([cm]?[jt]sx?|astro)$/i;

/** Una carpeta con solo imágenes o vacía no es una capa. */
const hasSource = (project: ProjectFolder, folder: string): boolean =>
  project.files(folder).some((name) => SOURCE_FILE.test(name)) ||
  project.folders(folder).some((name) => hasSource(project, `${folder}/${name}`));

/** Patrones de las carpetas pedidas que existen y tienen código. */
export const patternsOf = (project: ProjectFolder, prefix: string, folders: string[]): string[] =>
  folders.filter((folder) => hasSource(project, prefix + folder)).map((folder) => `${prefix}${folder}/*`);

export const layersFrom = (project: ProjectFolder, prefix: string, layers: FolderLayer[]): LayerConfig[] => layers
  .map(({ name, folders }): LayerConfig => ({ name, patterns: patternsOf(project, prefix, folders) }))
  .filter(({ patterns }) => patterns?.length);

export const directionsOf = (layers: FolderLayer[]): Record<string, string[]> =>
  Object.fromEntries(layers.map(({ name, allowed }) => [name, allowed]));

function entryFiles(project: ProjectFolder, prefix: string, entry: RegExp): string[] {
  const isEntry = (name: string) => entry.test(name) && !TEST_FILE.test(name);
  const inSource = prefix ? project.files(prefix.slice(0, -1)).filter(isEntry).map((name) => prefix + name) : [];
  return [...inSource, ...project.files('').filter((name) => isEntry(name) || TOOL_CONFIG.test(name))];
}

/** Donde se conecta todo: carpetas de arranque, archivos de entrada y configuración de herramientas. */
export function compositionOf(project: ProjectFolder, prefix: string, { folders, entry }: { folders: string[]; entry: RegExp }): LayerConfig[] {
  const patterns = patternsOf(project, prefix, folders);
  const files = entryFiles(project, prefix, entry);
  if (patterns.length + files.length === 0) return [];
  return [{ name: 'composition', ...(patterns.length > 0 && { patterns }), ...(files.length > 0 && { files }) }];
}

/** Suma carpetas a la capa de presentación, y la crea si aún no existe. */
export function extendPresentation(layers: LayerConfig[], extra: string[]): LayerConfig[] {
  const current = layers.find((layer) => layer.name === 'presentation');
  if (!current) return extra.length > 0 ? [...layers, { name: 'presentation', patterns: extra }] : layers;
  const patterns = [...new Set([...(current.patterns ?? []), ...extra])];
  return layers.map((layer) => layer === current ? { ...layer, patterns } : layer);
}
