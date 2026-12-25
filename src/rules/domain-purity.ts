import { dependencySuppressed } from '../ignores';
import { DiagnosticMessage, format } from '../i18n';
import { roleOf } from '../layer-role';
import { AutopsiaConfig, FileNode, Violation } from '../types';

const RULE = 'domain-purity';
const DATA_FACTS = new Set(['direct-fetch', 'data-global']);

interface Evidence {
  file: string;
  line: number;
  message: DiagnosticMessage;
  detail: DiagnosticMessage;
  suppressed: boolean;
}

function toViolation({ file, line, message, detail, suppressed }: Evidence): Violation {
  return {
    diagnostic: { message, detail },
    rule: RULE,
    severity: 'error',
    file,
    line,
    message: format(message.code, message.params, 'es'),
    detail: format(detail.code, detail.params, 'es'),
    ...(suppressed ? { suppressed: true } : {}),
  };
}

/** fetch, almacenamiento, window, JSX… usados dentro del dominio. */
function runtimeEvidence(node: FileNode, layer: string, isGuarded: boolean): Evidence[] {
  return (node.codeFacts ?? [])
    // direct-data-access ya reporta fetch y almacenamiento en las capas que vigila.
    .filter((fact) => fact.kind === 'host-global' || (DATA_FACTS.has(fact.kind) && !isGuarded))
    .map((fact) => ({
      file: node.path,
      line: fact.line,
      message: { code: 'rule.domainRuntime', params: { p0: layer, p1: fact.params.p0 } },
      detail: { code: 'rule.domainRuntimeHint', params: {} },
      suppressed: fact.suppressedRules?.some((rule) => rule === '*' || rule === RULE) ?? false,
    }));
}

/** Tipos declarados en capas de las que el dominio no puede depender. */
function typeEvidence(node: FileNode, layer: string, allowed: string[], layerByPath: Map<string, string | null>): Evidence[] {
  return (node.dependencies ?? []).flatMap((dependency) => {
    const target = dependency.typeOnly && dependency.resolvedPath ? layerByPath.get(dependency.resolvedPath) : undefined;
    if (!target || target === layer || allowed.includes(target)) return [];
    return [{
      file: node.path,
      line: dependency.line,
      message: { code: 'rule.domainType' as const, params: { p0: layer, p1: target } },
      detail: { code: 'rule.import' as const, params: { p0: dependency.resolvedPath! } },
      suppressed: dependencySuppressed(dependency, RULE),
    }];
  });
}

/**
 * El dominio no conoce nada del exterior. Cubre lo que las demás reglas no ven:
 * globales del entorno (fetch, localStorage, window…), JSX, y tipos importados
 * de capas externas: la Dependency Rule también prohíbe nombrar sus formatos.
 */
export function checkDomainPurity(nodes: FileNode[], config: AutopsiaConfig): Violation[] {
  const layerByPath = new Map(nodes.map((node) => [node.path, node.layer]));
  const guarded = new Set(config.noDirectDataAccessIn);
  const domainLayers = new Map(config.layers.filter((l) => roleOf(l.name) === 'domain').map((l) => [l.name, l]));

  return nodes.flatMap((node) => {
    const layer = domainLayers.get(node.layer ?? '');
    if (!layer) return [];
    const types = layer.allowedDependencies ? typeEvidence(node, layer.name, layer.allowedDependencies, layerByPath) : [];
    return [...runtimeEvidence(node, layer.name, guarded.has(layer.name)), ...types].map(toViolation);
  });
}
