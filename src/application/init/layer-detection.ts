import { AutopsiaConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { installedPackages } from './data-access';

export interface DetectedLayer {
  /** Nombre canónico de la capa (presentation, domain, data, infrastructure) */
  name: string;
  /** Carpetas reales, bajo la raíz del código, que la componen */
  folders: string[];
}

const LAYER_CANDIDATES: DetectedLayer[] = [
  { name: 'presentation', folders: ['presentation', 'ui', 'screens', 'views', 'view'] },
  { name: 'domain', folders: ['domain', 'core'] },
  { name: 'data', folders: ['data', 'repositories'] },
  { name: 'infrastructure', folders: ['infrastructure', 'infra', 'services'] },
];

const FEATURE_CONTAINERS = ['features', 'modules'];

const lastSegment = (folder: string): string => folder.slice(folder.lastIndexOf('/') + 1).toLowerCase();

/** Con Expo Router, `app/` son las rutas. Sin él es una carpeta de código más. Si no hay package.json que lo diga, se supone. */
export function usesExpoRouter(project: ProjectFolder): boolean {
  const hasRootLayout = ['app', 'src/app'].some((folder) => project.files(folder).some((file) => /^_layout\.[jt]sx?$/.test(file)));
  const installed = installedPackages(project);
  return hasRootLayout || installed.has('expo-router') || (installed.size === 0 && ['app', 'src/app'].some((folder) => project.exists(folder)));
}

/** Carpeta donde vive el código: `src`, o `app` en las apps de React Native que lo organizan así. */
export function sourceRoot(project?: ProjectFolder): string {
  const isAppFolder = !!project && !project.isDirectory('src') && project.isDirectory('app') && !usesExpoRouter(project);
  return isAppFolder ? 'app' : 'src';
}

/** ¿La mayoría de las features ya tiene un `index`? Si no, exigirlo sería inventar una regla ajena. */
export function hasPublicApi(project: ProjectFolder, container: string): boolean {
  const contents = project.folders(container).map((name) => `${container}/${name}`)
    .map((feature) => ({ files: project.files(feature), folders: project.folders(feature) }));
  const features = contents.filter(({ files, folders }) => files.length + folders.length > 0);
  const withIndex = features.filter(({ files }) => files.some((file) => /^index\.[jt]sx?$/.test(file)));
  return withIndex.length * 2 >= features.length;
}

const holdsComponents = (project: ProjectFolder, folder: string): boolean =>
  project.files(folder).some((file) => /\.[jt]sx$/.test(file)) || project.folders(folder).some((child) => holdsComponents(project, `${folder}/${child}`));

/** `core` puede ser el negocio o lo que comparte toda la app: con componentes dentro, no es el dominio. */
const isSharedCore = (project: ProjectFolder, folder: string): boolean => lastSegment(folder) === 'core' && holdsComponents(project, folder);

/** Busca bajo la raíz del código carpetas cuyos nombres correspondan a capas típicas. */
export function detectLayers(project: ProjectFolder): DetectedLayer[] {
  // Layer-first and one feature level: stop at the layer boundary so nested
  // folders such as domain/services do not become overlapping layers.
  const root = sourceRoot(project);
  const nested = FEATURE_CONTAINERS.flatMap((container) =>
    project.folders(`${root}/${container}`).flatMap((feature) =>
      project.folders(`${root}/${container}/${feature}`).map((layer) => `${container}/${feature}/${layer}`)));
  const present = [...project.folders(root), ...nested];
  return LAYER_CANDIDATES
    .map(({ name, folders }) => ({ name, folders: present.filter((folder) => folders.includes(lastSegment(folder)) && !isSharedCore(project, `${root}/${folder}`)).sort() }))
    .filter(({ folders }) => folders.length > 0);
}

/**
 * Detecta carpetas de features o módulos (src/features/*, features/*, src/modules/*, modules/*)
 * que tengan subcarpetas de features reales.
 */
export function detectFeatures(project: ProjectFolder): AutopsiaConfig['features'] {
  const root = sourceRoot(project);
  const containers = [`${root}/features`, 'features', `${root}/modules`, 'modules'].filter((folder) => project.folders(folder).length > 0);
  if (containers.length === 0) return undefined;
  return {
    patterns: containers.map((folder) => `${folder}/*`),
    enforcePublicApi: containers.every((folder) => hasPublicApi(project, folder)),
  };
}
