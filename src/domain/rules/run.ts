import { confidenceOf, severityFor } from '../confidence';
import { AutopsiaConfig, FileNode, RuleLevel, Violation } from '../types';
import { checkDependencyDirection } from './dependency-direction';
import { checkDirectDataAccess } from './direct-data-access';
import { checkForbiddenExternal } from './forbidden-external';
import { checkCircularDeps } from './circular-deps';
import { checkFeatureBoundaries } from './feature-boundaries';
import { checkCodeFacts } from './code-facts';
import { checkContracts } from './contracts';
import { checkDomainPurity } from './domain-purity';
import { checkApiCalls } from './api-calls';
import { checkLateMiddleware, checkOpenRoutes, checkUnvalidatedBodies } from './open-routes';
import { checkUnregisteredControllers } from './nest-modules';
import { checkScreens } from './screens';
import { checkShadowedRoutes } from './shadowed-routes';

/**
 * Ejecuta las reglas respetando la sección "rules" del config:
 *   "rules": { "dependency-direction": "error" | "warning" | "off" }
 * Default: "error" para las reglas de arquitectura y "warning" para las de
 * calidad. react-hooks, security, broken-flow y api-calls son errores: sus
 * patrones rompen la app o la exponen. "warning" se reporta pero no falla --ci; "off" ni
 * siquiera corre la regla. "error" frena lo confirmado: lo probable se avisa sin romper el CI.
 */

export const ALL_RULES = [
  'dependency-direction',
  'direct-data-access',
  'forbidden-external',
  'circular-deps',
  'feature-boundaries',
  'scrollview-map',
  'flatlist-performance',
  'component-size',
  'memory-leak',
  'render-bottleneck',
  'runtime-safety',
  'domain-purity',
  'react-hooks',
  'bug-risk',
  'security',
  'clean-code',
  'unused-export',
  'contracts',
  'test-quality',
  'broken-flow',
  'api-calls',
  'unfinished',
  'release-ready',
] as const;

export type RuleName = (typeof ALL_RULES)[number];

/** Las reglas de calidad son recomendaciones: avisan sin romper el CI salvo que se pidan como error. */
const DEFAULT_LEVELS: Partial<Record<RuleName, RuleLevel>> = {
  'scrollview-map': 'warning',
  'flatlist-performance': 'warning',
  'component-size': 'warning',
  'memory-leak': 'warning',
  'render-bottleneck': 'warning',
  'runtime-safety': 'warning',
  'bug-risk': 'warning',
  'clean-code': 'warning',
  'unused-export': 'warning',
  'test-quality': 'warning',
  unfinished: 'warning',
  'release-ready': 'warning',
};

export const defaultLevel = (rule: RuleName): RuleLevel => DEFAULT_LEVELS[rule] ?? 'error';

export function ruleLevel(config: AutopsiaConfig, rule: RuleName): RuleLevel {
  return config.rules?.[rule] ?? defaultLevel(rule);
}

export interface Surroundings {
  /** Tests y ajustes nativos: tienen hallazgos, pero no son arquitectura. */
  outside?: FileNode[];
  /** Archivos del backend cuando vive en otra carpeta. */
  backend?: FileNode[];
}

export function runRules(graph: FileNode[], config: AutopsiaConfig, { outside = [], backend = [] }: Surroundings = {}): Violation[] {
  const specific: Partial<Record<RuleName, () => Violation[]>> = {
    'dependency-direction': () => checkDependencyDirection(graph, config),
    'direct-data-access': () => checkDirectDataAccess(graph, config),
    'forbidden-external': () => checkForbiddenExternal(graph, config),
    'circular-deps': () => checkCircularDeps(graph),
    'feature-boundaries': () => checkFeatureBoundaries(graph, config),
    'domain-purity': () => checkDomainPurity(graph, config),
    contracts: () => checkContracts(graph, config),
    'test-quality': () => checkCodeFacts(outside, 'test-quality'),
    'broken-flow': () => [...checkCodeFacts(graph, 'broken-flow'), ...checkScreens(graph), ...checkShadowedRoutes(graph), ...checkUnregisteredControllers(graph)],
    'api-calls': () => checkApiCalls(graph, backend),
    'release-ready': () => [...checkCodeFacts([...graph, ...outside], 'release-ready'), ...checkOpenRoutes(graph), ...checkUnvalidatedBodies(graph, config), ...checkLateMiddleware(graph)],
  };

  return ALL_RULES.flatMap((rule) => {
    const level = ruleLevel(config, rule);
    if (level === 'off') return [];
    // El resto de reglas se alimenta de los patrones que el escáner dejó en cada archivo.
    const check = specific[rule] ?? (() => checkCodeFacts(graph, rule));
    return check().map((violation) => ({ ...violation, severity: severityFor(rule, level, confidenceOf(violation)) }));
  });
}
