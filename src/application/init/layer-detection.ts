import { ProjectFolder } from '../ports';

export interface DetectedLayer {
  /** Nombre canónico de la capa (presentation, domain, data, infrastructure) */
  name: string;
  /** Carpetas reales bajo src/ que la componen */
  folders: string[];
}

export const LAYER_CANDIDATES: DetectedLayer[] = [
  { name: 'presentation', folders: ['presentation', 'ui', 'screens', 'views'] },
  { name: 'domain', folders: ['domain', 'core'] },
  { name: 'data', folders: ['data', 'repositories'] },
  { name: 'infrastructure', folders: ['infrastructure', 'infra', 'services'] },
];

const FEATURE_CONTAINERS = ['features', 'modules'];

const lastSegment = (folder: string): string => folder.slice(folder.lastIndexOf('/') + 1).toLowerCase();

/** Busca bajo <root>/src carpetas cuyos nombres correspondan a capas típicas. */
export function detectLayers(project: ProjectFolder): DetectedLayer[] {
  // Layer-first and one feature level: stop at the layer boundary so nested
  // folders such as domain/services do not become overlapping layers.
  const nested = FEATURE_CONTAINERS.flatMap((container) =>
    project.folders(`src/${container}`).flatMap((feature) =>
      project.folders(`src/${container}/${feature}`).map((layer) => `${container}/${feature}/${layer}`)));
  const present = [...project.folders('src'), ...nested];
  return LAYER_CANDIDATES
    .map(({ name, folders }) => ({ name, folders: present.filter((folder) => folders.includes(lastSegment(folder))).sort() }))
    .filter(({ folders }) => folders.length > 0);
}

/**
 * Detecta carpetas de features o módulos (src/features/*, features/*, src/modules/*, modules/*)
 * que tengan subcarpetas de features reales.
 */
export function detectFeaturesPatterns(project: ProjectFolder): string[] {
  return ['src/features', 'features', 'src/modules', 'modules']
    .filter((folder) => project.folders(folder).length > 0)
    .map((folder) => `${folder}/*`);
}
