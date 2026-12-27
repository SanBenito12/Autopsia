import { AutopsiaConfig, FileNode, RuleLevel, Violation } from '../types';
import { checkDependencyDirection } from './dependency-direction';
import { checkDirectDataAccess } from './direct-data-access';
import { checkForbiddenExternal } from './forbidden-external';
import { checkCircularDeps } from './circular-deps';
import { checkFeatureBoundaries } from './feature-boundaries';
import { checkCodeFacts } from './code-facts';
import { checkContracts } from './contracts';
import { checkDomainPurity } from './domain-purity';

/**
 * Ejecuta las reglas respetando la sección "rules" del config:
 *   "rules": { "dependency-direction": "error" | "warning" | "off" }
 * Default: "error" para las reglas de arquitectura y "warning" para las de
 * calidad. react-hooks y security son errores: sus patrones rompen la app o la
 * exponen. "warning" se reporta pero no falla --ci; "off" ni
 * siquiera corre la regla.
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
};

export const defaultLevel = (rule: RuleName): RuleLevel => DEFAULT_LEVELS[rule] ?? 'error';

export function ruleLevel(config: AutopsiaConfig, rule: RuleName): RuleLevel {
  return config.rules?.[rule] ?? defaultLevel(rule);
}

/** `tests` no forma parte del grafo: solo lo mira la regla que juzga los tests. */
export function runRules(graph: FileNode[], config: AutopsiaConfig, tests: FileNode[] = []): Violation[] {
  const specific: Partial<Record<RuleName, () => Violation[]>> = {
    'dependency-direction': () => checkDependencyDirection(graph, config),
    'direct-data-access': () => checkDirectDataAccess(graph, config),
    'forbidden-external': () => checkForbiddenExternal(graph, config),
    'circular-deps': () => checkCircularDeps(graph),
    'feature-boundaries': () => checkFeatureBoundaries(graph, config),
    'domain-purity': () => checkDomainPurity(graph, config),
    contracts: () => checkContracts(graph, config),
    'test-quality': () => checkCodeFacts(tests, 'test-quality'),
  };

  return ALL_RULES.flatMap((rule) => {
    const severity = ruleLevel(config, rule);
    if (severity === 'off') return [];
    // El resto de reglas se alimenta de los patrones que el escáner dejó en cada archivo.
    const check = specific[rule] ?? (() => checkCodeFacts(graph, rule));
    return check().map((violation) => ({ ...violation, severity }));
  });
}
