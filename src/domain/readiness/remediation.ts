import { RemediationPriority, RemediationStep, RemediationStepId, Violation } from '../types';

const STEPS: { id: RemediationStepId; priority: RemediationPriority; rules: string[] }[] = [
  { id: 'runtime-safety', priority: 'critical', rules: ['broken-flow', 'api-calls', 'runtime-safety', 'react-hooks', 'bug-risk', 'security', 'contracts'] },
  { id: 'memory-leak', priority: 'critical', rules: ['memory-leak'] },
  {
    id: 'architecture',
    priority: 'high',
    rules: ['dependency-direction', 'direct-data-access', 'forbidden-external', 'circular-deps', 'feature-boundaries', 'domain-purity'],
  },
  { id: 'render-bottleneck', priority: 'high', rules: ['render-bottleneck'] },
  { id: 'ui-lists-size', priority: 'medium', rules: ['scrollview-map', 'flatlist-performance', 'component-size'] },
  { id: 'clean-code', priority: 'medium', rules: ['unfinished', 'release-ready', 'clean-code', 'unused-export', 'test-quality'] },
];
const MAX_FLOWS = 5;

/** Flujos con más hallazgos primero. */
function mostAffectedFlows(violations: Violation[], flowByFile: Record<string, string>): string[] {
  const counts = new Map<string, number>();
  for (const { file } of violations) {
    const flow = flowByFile[file];
    if (flow) counts.set(flow, (counts.get(flow) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_FLOWS)
    .map(([name]) => name);
}

/** Qué arreglar primero: solo los pasos con hallazgos pendientes. */
export function buildRemediationPlan(violations: Violation[], flowByFile: Record<string, string>): RemediationStep[] {
  return STEPS.flatMap(({ id, priority, rules }) => {
    const matching = violations.filter((v) => rules.includes(v.rule));
    if (matching.length === 0) return [];
    return [{
      id,
      priority,
      count: matching.length,
      filesCount: new Set(matching.map((v) => v.file)).size,
      affectedFlows: mostAffectedFlows(matching, flowByFile),
      rules,
    }];
  });
}
