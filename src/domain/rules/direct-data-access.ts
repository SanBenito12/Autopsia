import { factSuppressed } from '../ignores';
import { AutopsiaConfig, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { externalOccurrences, matchesModule } from './occurrences';

const RULE = 'direct-data-access';

/**
 * Regla 2 — Acceso directo a datos en la UI.
 * Pantallas/componentes importando axios, fetch wrappers, clientes de
 * Supabase, etc., saltándose repositorios y casos de uso.
 */
export function checkDirectDataAccess(nodes: FileNode[], config: AutopsiaConfig): Violation[] {
  const guarded = new Set(config.noDirectDataAccessIn);
  const isDataModule = (specifier: string) => config.dataAccessModules.some((m) => matchesModule(specifier, m));

  return nodes.flatMap((node) => {
    const layer = node.layer;
    if (!layer || !guarded.has(layer)) return [];
    const report = (source: string, line: number | undefined, isSuppressed: boolean) => toViolation({
      rule: RULE,
      file: node.path,
      line,
      message: { code: 'rule.data', params: { p0: source, p1: layer } },
      detail: { code: 'rule.repository', params: {} },
      isSuppressed,
    });
    const imports = externalOccurrences(node).filter(({ target, describesOnly }) => !describesOnly && isDataModule(target));
    const globals = (node.codeFacts ?? []).filter((fact) => fact.kind === 'direct-fetch' || fact.kind === 'data-global');
    return [
      ...imports.map(({ target, line, isSuppressed }) => report(target, line, isSuppressed(RULE))),
      ...globals.map((fact) => report(String(fact.params.p0 ?? 'fetch()'), fact.line, factSuppressed(fact, RULE))),
    ];
  });
}
