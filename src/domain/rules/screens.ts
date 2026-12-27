import { includesRule } from '../ignores';
import { closest } from '../similar';
import { FileNode, Violation } from '../types';
import { toViolation } from '../violation';

const RULE = 'broken-flow';

/** Navegar a una pantalla que nadie registró: al tocar el botón no pasa nada. */
export function checkScreens(nodes: FileNode[]): Violation[] {
  const links = nodes.flatMap(({ path: file, screens }) => screens ? [{ file, ...screens }] : []);
  const registered = new Set(links.flatMap((link) => link.registered.map(({ name }) => name)));
  // Con un solo nombre dinámico la lista está incompleta: callar es mejor que acusar en falso.
  if (registered.size === 0 || links.some((link) => link.hasUnknown)) return [];
  return links.flatMap(({ file, visited }) => visited.filter(({ name }) => !registered.has(name)).map(({ name, line, suppressedRules }) => {
    const suggestion = closest(name, registered);
    return toViolation({
      rule: RULE,
      file,
      line,
      message: { code: 'rule.unknownScreen', params: { p0: name } },
      detail: suggestion ? { code: 'rule.unknownScreenSimilar', params: { p0: suggestion } } : { code: 'rule.unknownScreenHint', params: { p0: name } },
      isSuppressed: includesRule(suppressedRules, RULE),
    });
  }));
}
