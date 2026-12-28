import { includesRule } from '../ignores';
import { FileNode, Violation } from '../types';
import { toViolation } from '../violation';

const RULE = 'broken-flow';

/** Un controlador que ningún módulo registra: Nest no publica sus rutas y todas responden 404. */
export function checkUnregisteredControllers(nodes: FileNode[]): Violation[] {
  const evidence = nodes.flatMap(({ nest }) => nest ?? []);
  // Si algún módulo registra una lista que no se puede seguir, podría estar ahí.
  if (!evidence.some(({ isModule }) => isModule) || evidence.some(({ isOpen }) => isOpen)) return [];
  const registered = new Set(evidence.flatMap((nest) => nest.registered));
  return nodes.flatMap(({ path: file, nest }) => (nest?.controllers ?? []).filter(({ id }) => !registered.has(id)).map((controller) => toViolation({
    rule: RULE,
    file,
    line: controller.line,
    confidence: 'confirmed',
    message: { code: 'rule.unregisteredController', params: { p0: controller.name } },
    detail: { code: 'rule.unregisteredControllerHint', params: {} },
    isSuppressed: includesRule(controller.suppressedRules, RULE),
  })));
}
