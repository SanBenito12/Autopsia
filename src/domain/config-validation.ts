import { DiagnosticMessage, MessageKey, MessageParams } from '../shared/i18n';
import { DEFAULT_LIMITS } from './limits';
import { ALL_RULES } from './rules/run';
import { AnalysisIssue, AutopsiaConfig, ContractConfig, LayerConfig } from './types';
import { toIssue } from './violation';

/** El archivo lo escribe una persona: cualquier campo puede traer cualquier cosa. */
type Raw<T> = { [K in keyof T]?: unknown };
type Problems = DiagnosticMessage[];

const PLATFORMS: unknown[] = ['react-native', 'web', 'node'];
const INPUTS: string[] = ['body', 'query', 'params'];
const LEVELS: unknown[] = ['error', 'warning', 'off'];
const RULE_NAMES: readonly string[] = ALL_RULES;

const problem = (code: MessageKey, params: MessageParams = {}): DiagnosticMessage => ({ code, params });
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
/** Campo opcional: ausente es válido. */
const isOptional = (value: unknown, isValid: (v: unknown) => boolean): boolean => value === undefined || isValid(value);
const isBoolean = (value: unknown): boolean => typeof value === 'boolean';

/** Ruta relativa exacta: sin comodines, segmentos vacíos ni `..`. */
const isExactPath = (file: string): boolean =>
  !/[\\:*?]/.test(file) && !file.startsWith('/') && file.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

function hasValidPaths({ patterns, files }: Raw<LayerConfig>): boolean {
  if (!isOptional(patterns, isTextList) || !isOptional(files, isTextList)) return false;
  const exact = (files ?? []) as string[];
  return exact.every(isExactPath) && ((patterns ?? []) as string[]).length + exact.length > 0;
}

function layerProblems(layer: unknown, index: number, layers: unknown[]): Problems {
  if (!layer || typeof layer !== 'object') return [problem('config.layerObject')];
  const { name, forbiddenExternal, allowedDependencies, ...paths } = layer as Raw<LayerConfig>;
  if (!isText(name)) return [problem('config.name')];

  const params = { p0: name };
  const problems: Problems = [];
  const isRepeated = layers.slice(0, index).some((other) => (other as Raw<LayerConfig> | null)?.name === name);
  if (isRepeated) problems.push(problem('config.duplicate', params));
  if (!hasValidPaths(paths)) problems.push(problem('config.paths', params));
  if (!isOptional(forbiddenExternal, isTextList)) problems.push(problem('config.external', params));
  if (!isOptional(allowedDependencies, isTextList)) problems.push(problem('config.allowed', params));
  return problems;
}

/** Nombres de capa que se usan pero no existen. */
function referenceProblems(layers: (LayerConfig | null)[], guarded: unknown, names: Set<string>): Problems {
  const dependencies = layers.flatMap((layer) => {
    const allowed: unknown = layer?.allowedDependencies;
    const unknown = Array.isArray(allowed) ? allowed.filter((name) => !names.has(name)) : [];
    return unknown.map((name) => problem('config.unknownDependency', { p0: layer?.name ?? '', p1: name }));
  });
  const unknownGuarded = Array.isArray(guarded) ? guarded.filter((name) => !names.has(name)) : [];
  return [...dependencies, ...unknownGuarded.map((name) => problem('config.unknownLayer', { p0: name }))];
}

function areValidLimits(limits: unknown): boolean {
  return isObject(limits) && Object.entries(limits).every(([name, value]) =>
    name in DEFAULT_LIMITS && isOptional(value, (v) => Number.isInteger(v) && Number(v) > 0));
}

function ruleProblems(rules: unknown): Problems {
  if (rules === undefined) return [];
  const problems = isObject(rules) ? [] : [problem('config.rules')];
  const levels = rules && typeof rules === 'object' ? Object.entries(rules) : [];
  return [...problems, ...levels.flatMap(([rule, level]) => [
    ...(RULE_NAMES.includes(rule) ? [] : [problem('config.unknownRule', { p0: rule })]),
    ...(LEVELS.includes(level) ? [] : [problem('config.level', { p0: rule, p1: level })]),
  ])];
}

function areValidFeatures(features: unknown): boolean {
  return isObject(features) &&
    isOptional(features.patterns, isTextList) &&
    isOptional(features.enforcePublicApi, isBoolean) &&
    isOptional(features.isolated, isBoolean) &&
    isOptional(features.allowedCrossImports, (cross) => isObject(cross) && Object.values(cross).every(isTextList));
}

function isValidContract(contract: unknown): boolean {
  if (!isObject(contract)) return false;
  const { name, routes, except, validates, uses } = contract as Raw<ContractConfig>;
  const hasTerms = [validates, uses].some((terms) => isTextList(terms) && terms.length > 0);
  return isText(name) && hasTerms && [routes, except, uses].every((list) => isOptional(list, isTextList)) &&
    isOptional(validates, (list) => isTextList(list) && list.every((source) => INPUTS.includes(source)));
}

function isValidRelease(release: unknown): boolean {
  const { from, to } = (release ?? {}) as { from?: unknown; to?: unknown };
  return typeof release === 'object' && release !== null && isOptional(from, isText) && isOptional(to, isText);
}

function configProblems(config: AutopsiaConfig): Problems {
  const check = (isValid: boolean, code: MessageKey): Problems => isValid ? [] : [problem(code)];
  const names = new Set(config.layers.map((layer) => layer?.name).filter(isText));
  return [
    ...check(isTextList(config.dataAccessModules), 'config.dataModules'),
    ...check(isTextList(config.noDirectDataAccessIn), 'config.noData'),
    ...check(isOptional(config.strict, isBoolean), 'config.strict'),
    ...check(isOptional(config.ignore, isTextList), 'config.ignore'),
    ...config.layers.flatMap(layerProblems),
    ...referenceProblems(config.layers, config.noDirectDataAccessIn, names),
    ...check(isOptional(config.platform, (platform) => PLATFORMS.includes(platform)), 'config.platform'),
    ...check(isOptional(config.limits, areValidLimits), 'config.limits'),
    ...ruleProblems(config.rules),
    ...check(isOptional(config.contracts, (list) => Array.isArray(list) && list.every(isValidContract)), 'config.contracts'),
    ...check(isOptional(config.features, areValidFeatures), 'config.features'),
    ...check(isOptional(config.backend, isText), 'config.backend'),
    ...check(isOptional(config.release, isValidRelease), 'config.release'),
  ];
}

/** Valida errores de configuración que volverían ambiguo o incompleto el scan. */
export function validateConfig(config: AutopsiaConfig): AnalysisIssue[] {
  // Sin capas también es válido: se revisa el código sin exigir una arquitectura.
  const problems = Array.isArray(config?.layers) ? configProblems(config) : [problem('config.layers')];
  return problems.map((message) => toIssue({ kind: 'invalid-config', message }));
}
