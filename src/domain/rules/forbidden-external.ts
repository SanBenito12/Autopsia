import { AutopsiaConfig, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { externalOccurrences, matchesModule } from './occurrences';

const RULE = 'forbidden-external';

/**
 * Regla 3 — Módulos externos prohibidos por capa.
 * Caso típico: domain importando react, react-native, axios o @supabase/*.
 * El domain debe ser TypeScript puro.
 */
export function checkForbiddenExternal(nodes: FileNode[], config: AutopsiaConfig): Violation[] {
  const forbiddenByLayer = new Map(config.layers.map((l) => [l.name, l.forbiddenExternal ?? []]));

  return nodes.flatMap((node) => {
    const layer = node.layer;
    if (!layer) return [];
    const forbidden = forbiddenByLayer.get(layer) ?? [];
    return externalOccurrences(node).flatMap(({ target, line, isSuppressed }) => {
      const hit = forbidden.find((f) => matchesModule(target, f));
      if (!hit) return [];
      return [toViolation({
        rule: RULE,
        file: node.path,
        line,
        message: { code: 'rule.external', params: { p0: layer, p1: target } },
        detail: { code: 'rule.free', params: { p0: hit } },
        isSuppressed: isSuppressed(RULE),
      })];
    });
  });
}
