import { AutopsiaConfig, LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { buildConfig } from './layered-config';

/** Capas de Feature-Sliced Design, de arriba abajo. Cada una solo puede usar las que tiene debajo. */
const FSD_LAYERS = ['app', 'processes', 'pages', 'widgets', 'features', 'entities', 'shared'];
/** Divididas en slices: uno no puede usar otro de su misma capa, y desde fuera solo se entra por su index. */
const SLICED = ['processes', 'pages', 'widgets', 'features', 'entities'];
const ENTRY_FILES = ['App.tsx', 'App.jsx', 'index.ts', 'index.js', 'src/main.tsx', 'src/main.jsx', 'src/index.tsx', 'src/App.tsx'];

/** `entities` y `shared` juntas son la firma de FSD; ninguna otra organización habitual usa las dos. */
export const isFeatureSliced = (project: ProjectFolder): boolean =>
  ['entities', 'shared'].every((layer) => project.isDirectory(`src/${layer}`)) &&
  ['features', 'widgets', 'pages'].some((layer) => project.isDirectory(`src/${layer}`));

export function buildFeatureSlicedConfig(project: ProjectFolder): AutopsiaConfig {
  const found = FSD_LAYERS.filter((layer) => project.isDirectory(`src/${layer}`));
  const names = found.length > 0 ? found : FSD_LAYERS.filter((layer) => layer !== 'processes');
  const files = ENTRY_FILES.filter((file) => project.exists(file));
  const layers = names.map((name, index): LayerConfig => ({
    name,
    patterns: [`src/${name}/*`],
    ...(name === 'app' && files.length > 0 && { files }),
    allowedDependencies: names.slice(index + 1),
  }));
  return {
    ...buildConfig([], project),
    layers,
    // En FSD cada slice trae su propio segmento `api`: el acceso a datos no pertenece a una capa.
    noDirectDataAccessIn: [],
    features: { patterns: SLICED.filter((layer) => names.includes(layer)).map((layer) => `src/${layer}/*`), enforcePublicApi: true, isolated: true },
  };
}
