import { AutopsiaConfig, LayerConfig } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { detectPackageJsonDataAccess } from './data-access';
import { hasPublicApi } from './layer-detection';
import { defaultRules } from './layered-config';

interface FolderLayer {
  name: string;
  folders: string[];
  allowed?: string[];
}

const EXPO_LAYERS: FolderLayer[] = [
  { name: 'routes', folders: ['app'], allowed: ['features', 'components', 'services', 'hooks', 'constants'] },
  { name: 'features', folders: ['features', 'modules'], allowed: ['components', 'services', 'hooks', 'constants'] },
  { name: 'components', folders: ['components'], allowed: ['hooks', 'constants'] },
  { name: 'services', folders: ['services', 'api'], allowed: ['constants'] },
  { name: 'hooks', folders: ['hooks'], allowed: ['constants'] },
  { name: 'constants', folders: ['constants', 'utils'] },
];

const exampleLayers = (prefix: string): LayerConfig[] => [
  { name: 'routes', patterns: [`${prefix}app/*`], allowedDependencies: ['components', 'services'] },
  { name: 'components', patterns: [`${prefix}components/*`] },
  { name: 'services', patterns: [`${prefix}services/*`] },
];

/** Genera configuración adaptada a Expo Router y estructuras por carpetas. */
export function buildExpoConfig(project: ProjectFolder): AutopsiaConfig {
  const prefix = project.exists('src/app') ? 'src/' : '';
  const isPresent = (folder: string) => project.isDirectory(prefix + folder);
  const toPattern = (folder: string) => `${prefix}${folder}/*`;

  const present = EXPO_LAYERS
    .map((layer) => ({ ...layer, folders: layer.folders.filter(isPresent) }))
    .filter(({ folders }) => folders.length > 0);
  const names = present.map(({ name }) => name);
  const layers = present.map(({ name, folders, allowed }): LayerConfig => ({
    name,
    patterns: folders.map(toPattern),
    allowedDependencies: allowed?.filter((target) => names.includes(target)),
  }));

  const featureFolder = ['features', 'modules'].find(isPresent);
  return {
    layers: layers.length > 0 ? layers : exampleLayers(prefix),
    dataAccessModules: detectPackageJsonDataAccess(project).dataAccessModules,
    noDirectDataAccessIn: ['routes', 'components'].filter((name) => names.includes(name)),
    rules: defaultRules(),
    strict: true,
    ...(featureFolder && { features: { patterns: [toPattern(featureFolder)], enforcePublicApi: hasPublicApi(project, prefix + featureFolder) } }),
  };
}
