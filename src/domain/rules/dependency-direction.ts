import { AutopsiaConfig, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { internalOccurrences } from './occurrences';

const RULE = 'dependency-direction';

/**
 * Regla 1 — Dirección de dependencias.
 * Cada capa solo puede importar de las capas listadas en allowedDependencies.
 * Los imports "type-only" se excluyen (no generan acoplamiento en runtime).
 */
export function checkDependencyDirection(nodes: FileNode[], config: AutopsiaConfig): Violation[] {
  const layerByPath = new Map(nodes.map((n) => [n.path, n.layer]));
  const allowedByLayer = new Map(config.layers.map((l) => [l.name, l.allowedDependencies]));

  return nodes.flatMap((node) => {
    const layer = node.layer;
    const allowed = layer ? allowedByLayer.get(layer) : undefined;
    if (!layer || !allowed) return [];
    return internalOccurrences(node).flatMap(({ target, line, isSuppressed }) => {
      const targetLayer = layerByPath.get(target);
      if (!targetLayer || targetLayer === layer || allowed.includes(targetLayer)) return [];
      return [toViolation({
        rule: RULE,
        file: node.path,
        line,
        message: { code: 'rule.direction', params: { p0: layer, p1: targetLayer } },
        detail: { code: 'rule.import', params: { p0: target } },
        isSuppressed: isSuppressed(RULE),
      })];
    });
  });
}
