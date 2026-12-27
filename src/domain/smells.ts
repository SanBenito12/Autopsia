import { MessageKey, MessageParams } from '../shared/i18n';
import { Role, roleOf } from './layer-role';
import { isBound, publishedRoutes } from './rules/contracts';
import { ALL_RULES, ruleLevel } from './rules/run';
import { AnalysisIssue, AutopsiaConfig, FileNode, LayerConfig, SourceInventory } from './types';
import { toIssue } from './violation';

/**
 * Configuraciones que no son inválidas pero pueden dar un resultado limpio
 * aunque la arquitectura no lo esté. No bloquean el análisis: avisan.
 */
const ARCHITECTURE_RULES = ['dependency-direction', 'direct-data-access', 'forbidden-external', 'circular-deps', 'domain-purity'];
const CATCH_ALL = /^(\*|src\/?\*?|\.\/?\*?|src\/\*\*?)$/;
/** Por debajo de esta fracción de archivos, la capa de dominio se considera vacía de lógica. */
const THIN_DOMAIN_SHARE = 0.05;
const THIN_DOMAIN_MIN_FILES = 50;
const EXAMPLES = 3;

const smell = (code: MessageKey, params: MessageParams = {}): AnalysisIssue => toIssue({ kind: 'config-smell', message: { code, params } });

function directionSmells(layer: LayerConfig, role: Role | undefined): AnalysisIssue[] {
  if (layer.allowedDependencies === undefined) {
    return role === 'composition' ? [] : [smell('smell.unrestricted', { p0: layer.name })];
  }
  return layer.allowedDependencies.flatMap((target) => {
    const targetRole = roleOf(target);
    const params = { p0: layer.name, p1: target };
    if (role === 'presentation' && targetRole === 'data') return [smell('smell.uiToData', params)];
    const isOutward = role === 'domain' && (targetRole === 'presentation' || targetRole === 'data');
    return isOutward ? [smell('smell.domainOutward', params)] : [];
  });
}

/** Capas sin archivos, o un dominio demasiado pequeño para el tamaño del proyecto. */
function sizeSmells(layer: LayerConfig, role: Role | undefined, graph: FileNode[]): AnalysisIssue[] {
  if (graph.length === 0) return [];
  const files = graph.filter((node) => node.layer === layer.name).length;
  const classified = graph.filter((node) => node.layer).length;
  if (files === 0) return [smell('smell.emptyLayer', { p0: layer.name })];
  const isThin = role === 'domain' && classified >= THIN_DOMAIN_MIN_FILES && files / classified < THIN_DOMAIN_SHARE;
  return isThin ? [smell('smell.thinDomain', { p0: layer.name, p1: files, p2: classified })] : [];
}

function layerSmells(layer: LayerConfig, graph: FileNode[]): AnalysisIssue[] {
  const role = roleOf(layer.name);
  const catchAll = (layer.patterns ?? []).filter((pattern) => CATCH_ALL.test(pattern.trim()));
  return [
    ...directionSmells(layer, role),
    ...catchAll.map((pattern) => smell('smell.catchAll', { p0: layer.name, p1: pattern })),
    ...sizeSmells(layer, role, graph),
  ];
}

function dataGuardSmells({ layers, noDirectDataAccessIn, dataAccessModules }: AutopsiaConfig): AnalysisIssue[] {
  const uiLayers = layers.map((l) => l.name).filter((name) => roleOf(name) === 'presentation');
  const isUnguarded = uiLayers.length > 0 && !uiLayers.some((name) => noDirectDataAccessIn.includes(name));
  return [
    ...(isUnguarded ? [smell('smell.noDataGuard', { p0: uiLayers.join(', ') })] : []),
    ...(dataAccessModules.length === 0 ? [smell('smell.noDataModules')] : []),
  ];
}

function relaxedRuleSmells(config: AutopsiaConfig): AnalysisIssue[] {
  return ALL_RULES.filter((rule) => ARCHITECTURE_RULES.includes(rule)).flatMap((rule) => {
    const level = ruleLevel(config, rule);
    if (level === 'error') return [];
    return [smell(level === 'off' ? 'smell.ruleOff' : 'smell.ruleWarning', { p0: rule })];
  });
}

/** Un contrato que no alcanza a ninguna ruta parece cumplido sin haber comprobado nada. */
function contractSmells(graph: FileNode[], config: AutopsiaConfig): AnalysisIssue[] {
  const { contracts = [] } = config;
  if (contracts.length === 0 || ruleLevel(config, 'contracts') === 'off') return [];
  const routes = publishedRoutes(graph);
  return contracts.filter((contract) => !routes.some((route) => isBound(contract, route)))
    .map(({ name }) => smell('smell.contractUnmatched', { p0: name }));
}

/** Requiere un config ya validado. */
export function detectConfigSmells(graph: FileNode[], config: AutopsiaConfig): AnalysisIssue[] {
  return [
    ...config.layers.flatMap((layer) => layerSmells(layer, graph)),
    ...dataGuardSmells(config),
    ...relaxedRuleSmells(config),
    ...contractSmells(graph, config),
  ];
}

/** Archivos del proyecto que el análisis no cubre: sin este aviso, un resultado limpio engañaría. */
export function detectSourceGaps({ skippedJavascript, unsupported }: SourceInventory): AnalysisIssue[] {
  const gap = (code: MessageKey, files: string[]) =>
    files.length === 0 ? [] : [smell(code, { p0: files.length, p1: files.slice(0, EXAMPLES).join(', ') })];
  return [...gap('smell.skippedJs', skippedJavascript), ...gap('smell.unsupportedFiles', unsupported)];
}
