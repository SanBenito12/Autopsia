import { AutopsiaConfig, FeatureHealth, FileNode, Violation } from '../types';
import { inferFeatureOrFlow } from './flows';
import { ARCH_RULES, UI_QUALITY_RULES } from './rule-groups';

const STATUS_WEIGHT: Record<FeatureHealth['status'], number> = { critical: 0, warning: 1, healthy: 2 };

function groupBy<T>(items: T[], keyOf: (item: T) => string | null): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (key === null) continue;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Capas presentes, en el orden de la configuración. */
function layersOf(nodes: FileNode[], order: string[]): string[] {
  const present = new Set(nodes.flatMap((node) => node.layer ?? []));
  return [...order.filter((l) => present.has(l)), ...[...present].filter((l) => !order.includes(l))];
}

function healthOf(name: string, nodes: FileNode[], violationsByFile: Map<string, Violation[]>, layerOrder: string[]): FeatureHealth {
  const perFile = nodes.map((node) => violationsByFile.get(node.path) ?? []);
  const violations = perFile.flat();
  const clean = perFile.filter((found) => found.length === 0).length;
  const architectureViolations = violations.filter((v) => ARCH_RULES.has(v.rule)).length;
  const uiWarnings = violations.filter((v) => UI_QUALITY_RULES.has(v.rule)).length;
  const worst = uiWarnings > 0 ? 'warning' : 'healthy';
  return {
    name,
    files: nodes.length,
    layers: layersOf(nodes, layerOrder),
    architectureViolations,
    uiWarnings,
    healthPercent: Math.round((clean / nodes.length) * 100),
    status: architectureViolations > 0 ? 'critical' : worst,
  };
}

const issuesOf = (feature: FeatureHealth): number => feature.architectureViolations + feature.uiWarnings;

export function computeFeatureHealth(graph: FileNode[], allViolations: Violation[], config: AutopsiaConfig): FeatureHealth[] {
  const layerOrder = config.layers.map((l) => l.name);
  const violationsByFile = groupBy(allViolations, (v) => v.file);
  const byFeature = groupBy(graph, (node) => inferFeatureOrFlow(node.path, config));

  return [...byFeature]
    .map(([name, nodes]) => healthOf(name, nodes, violationsByFile, layerOrder))
    .sort((a, b) =>
      STATUS_WEIGHT[a.status] - STATUS_WEIGHT[b.status] ||
      issuesOf(b) - issuesOf(a) ||
      b.files - a.files ||
      a.name.localeCompare(b.name));
}
