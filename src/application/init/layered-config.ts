import { ALL_RULES, defaultLevel } from '../../domain/rules/run';
import { AutopsiaConfig, LayerConfig, RuleLevel } from '../../domain/types';
import { ProjectFolder } from '../ports';
import { detectPackageJsonDataAccess } from './data-access';
import { DetectedLayer, detectFeatures, LAYER_CANDIDATES, sourceRoot } from './layer-detection';

/**
 * Regla de dirección por defecto: las dependencias apuntan HACIA ADENTRO
 * (hacia domain), nunca al revés.
 * - presentation → domain: la UI consume casos de uso
 * - data → domain + infrastructure: los repositorios implementan contratos
 *   del domain y se apoyan en clientes de infrastructure
 * - infrastructure → domain: un RepositoryImpl/adapter importa interfaces
 *   y errores del domain (prohibírselo produce falsos positivos masivos)
 * - domain → nada: es el centro, TypeScript puro
 */
const DIRECTIONS: Record<string, string[]> = {
  presentation: ['domain'],
  data: ['domain', 'infrastructure'],
  infrastructure: ['domain'],
};

/** Lo mismo cuando el proyecto separa los casos de uso en `application`. */
export const LAYERED_DIRECTIONS: Record<string, string[]> = {
  presentation: ['application', 'domain'],
  application: ['domain'],
  data: ['infrastructure', 'domain'],
  infrastructure: ['domain'],
};

/** Sin domain ni application, prohibir a la UI usar un servicio no le dejaría ningún camino correcto. */
function allowedFor(name: string, directions: Record<string, string[]>, names: string[]): string[] {
  const allowed = (directions[name] ?? []).filter((target) => names.includes(target));
  if (name !== 'presentation' || allowed.length > 0) return allowed;
  return ['data', 'infrastructure'].filter((target) => names.includes(target)).slice(0, 1);
}

export const defaultRules = (): Record<string, RuleLevel> =>
  Object.fromEntries(ALL_RULES.map((rule) => [rule, defaultLevel(rule)]));

/** Construye la config a partir de las capas detectadas. */
export function buildConfig(detected: DetectedLayer[], project?: ProjectFolder): AutopsiaConfig {
  const names = detected.map((layer) => layer.name);
  const { dataAccessModules, domainForbidden } = detectPackageJsonDataAccess(project);
  const root = sourceRoot(project);
  const layers = detected.map(({ name, folders }): LayerConfig => ({
    name,
    patterns: folders.map((folder) => `${root}/${folder}/*`),
    allowedDependencies: allowedFor(name, DIRECTIONS, names),
    ...(name === 'domain' && { forbiddenExternal: domainForbidden }),
  }));

  // Con capas dentro de cada feature, son las capas las que marcan los límites.
  const hasLayeredFeatures = detected.some(({ folders }) => folders.some((folder) => /^(features|modules)\//.test(folder)));
  const features = hasLayeredFeatures || !project ? undefined : detectFeatures(project);
  return {
    layers,
    dataAccessModules,
    noDirectDataAccessIn: names.includes('presentation') ? ['presentation'] : [],
    rules: defaultRules(),
    strict: true,
    ...(features && { features }),
  };
}

/** Config de ejemplo cuando no se detecta ninguna capa. */
export const exampleConfig = (project?: ProjectFolder): AutopsiaConfig =>
  buildConfig(LAYER_CANDIDATES.map(({ name, folders }) => ({ name, folders: [folders[0]] })), project);

/** Limita cada capa a las que existen; composición puede conectar todas. */
export function withDirections(layers: LayerConfig[], directions: Record<string, string[]>): LayerConfig[] {
  const names = layers.map((layer) => layer.name);
  return layers.map((layer) => ({
    ...layer,
    allowedDependencies: layer.name === 'composition'
      ? names.filter((name) => name !== 'composition')
      : allowedFor(layer.name, directions, names),
  }));
}
