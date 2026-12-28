import { AutopsiaConfig } from '../../domain/types';
import { Ports, ProjectFolder } from '../ports';
import { formatJson } from '../json-format';
import { CONFIG_FILE, resolveConfigPath } from '../project-files';
import { buildBackendConfig, isBackend } from './backend-config';
import { buildExpoConfig } from './expo-config';
import { buildFeatureSlicedConfig, isFeatureSliced } from './feature-sliced-config';
import { DetectedLayer, detectLayers, usesExpoRouter } from './layer-detection';
import { buildConfig } from './layered-config';
import { buildReactNativeConfig } from './react-native-config';
import { buildWebConfig } from './web-config';

/**
 * `autopsia init` — genera un autopsia.config.json detectando la estructura
 * del proyecto: busca bajo src/ carpetas con nombres típicos de cada capa.
 */
export type InitPreset = 'react-native' | 'expo' | 'web' | 'backend' | 'feature-sliced';
export interface InitOptions { preset?: InitPreset; dryRun?: boolean }
export type InitStatus = 'created' | 'created-without-layers' | 'exists' | 'preview';

export interface InitResult {
  status: InitStatus;
  configPath: string;
  detected: DetectedLayer[];
  /** Ausente solo si ya existía una configuración y no se tocó. */
  config?: AutopsiaConfig;
  /** No se reconoció ninguna capa: se revisa el código sin exigir una arquitectura. */
  hasNoLayers?: boolean;
}

export interface InitCoverage {
  unclassifiedExamples: string[];
  totalFiles: number;
  classifiedFiles: number;
  percent: number;
}

const BUILDERS: Record<InitPreset, (project: ProjectFolder) => AutopsiaConfig> = {
  'react-native': buildReactNativeConfig,
  expo: buildExpoConfig,
  web: buildWebConfig,
  backend: buildBackendConfig,
  'feature-sliced': buildFeatureSlicedConfig,
};
export const INIT_PRESETS = Object.keys(BUILDERS) as InitPreset[];

const UNCLASSIFIED_EXAMPLES = 5;

/** Mide qué tanto del proyecto cubre el config recién generado. */
export function measureConfigCoverage({ analyzer }: Ports, root: string, config: AutopsiaConfig): InitCoverage {
  const graph = analyzer.buildGraph(root, config);
  const unclassified = graph.filter((node) => node.layer === null).map((node) => node.path);
  const totalFiles = graph.length;
  const classifiedFiles = totalFiles - unclassified.length;
  const percent = totalFiles === 0 ? 0 : Math.round((classifiedFiles / totalFiles) * 1000) / 10;
  return { totalFiles, classifiedFiles, percent, unclassifiedExamples: unclassified.slice(0, UNCLASSIFIED_EXAMPLES) };
}

/** Preset que sugiere el proyecto cuando no se pide uno. */
function inferPreset({ analyzer }: Ports, project: ProjectFolder, detected: DetectedLayer[]): InitPreset | undefined {
  if (isFeatureSliced(project)) return 'feature-sliced';
  const platform = analyzer.platformOf(project.root);
  if (platform === 'web') return 'web';
  if (platform !== 'react-native' && isBackend(project)) return 'backend';
  if (detected.length > 0) return platform === 'react-native' ? 'react-native' : undefined;
  if (usesExpoRouter(project)) return 'expo';
  return platform === 'react-native' || project.exists('App.tsx') ? 'react-native' : undefined;
}

/** ¿Ninguna capa propuesta existe? Entonces no hay arquitectura que exigir. */
function isGuess(project: ProjectFolder, { layers }: AutopsiaConfig): boolean {
  const targets = layers.flatMap(({ files = [], patterns = [] }) => [...files, ...patterns.map((pattern) => pattern.replace(/\*$/, ''))]);
  return !targets.some((target) => project.exists(target));
}

/**
 * Genera <root>/autopsia.config.json. Nunca sobrescribe un config existente
 * salvo con force=true.
 */
export function initProject(ports: Ports, root: string, force = false, options: InitOptions = {}): InitResult {
  const project = ports.openFolder(root);
  const configPath = resolveConfigPath(project);
  const detected = detectLayers(project);
  if (project.exists(CONFIG_FILE) && !force && !options.dryRun) return { status: 'exists', configPath, detected };

  const preset = options.preset ?? inferPreset(ports, project, detected);
  const proposed = preset ? BUILDERS[preset](project) : buildConfig(detected, project);
  const hasNoLayers = isGuess(project, proposed);
  const config = hasNoLayers ? { ...proposed, layers: [], noDirectDataAccessIn: [] } : proposed;
  if (options.dryRun) return { status: 'preview', configPath, detected, config, hasNoLayers };

  project.writeText(CONFIG_FILE, formatJson(project, config));
  return { status: hasNoLayers ? 'created-without-layers' : 'created', configPath, detected, config, hasNoLayers };
}
