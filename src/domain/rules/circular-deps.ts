import { Confidence, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { internalOccurrences } from './occurrences';

const RULE = 'circular-deps';

/** Recorrido en profundidad: un import hacia un archivo aún abierto cierra un ciclo. */
function findCycles(graph: Map<string, string[]>): string[][] {
  const state = new Map<string, 'open' | 'done'>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seen = new Set<string>();

  const close = (next: string): void => {
    const cycle = stack.slice(stack.indexOf(next));
    const key = [...cycle].sort().join('→');
    if (seen.has(key)) return;
    seen.add(key);
    cycles.push([...cycle, next]);
  };
  const visit = (node: string): void => {
    state.set(node, 'open');
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (state.get(next) === 'open') close(next);
      else if (!state.has(next)) visit(next);
    }
    stack.pop();
    state.set(node, 'done');
  };

  for (const node of graph.keys()) if (!state.has(node)) visit(node);
  return cycles;
}

/** ¿Todos los imports de esta arista llevan un comentario autopsia-ignore? */
function isEdgeSuppressed(from: FileNode | undefined, to: string): boolean {
  const occurrences = from ? internalOccurrences(from).filter(({ target }) => target === to) : [];
  return occurrences.length > 0 && occurrences.every(({ isSuppressed }) => isSuppressed(RULE));
}

const isModuleCycle = (cycle: string[]): boolean => cycle.every((file) => /\.module\.[cm]?[jt]s$/.test(file));

/**
 * Dos módulos de NestJS que se necesitan entre sí: con forwardRef es una forma admitida
 * por el framework. Sin él, uno de los dos llega vacío y la app puede no arrancar.
 */
function certaintyOf(cycle: string[], nodes: Map<string, FileNode>): Confidence {
  if (!isModuleCycle(cycle)) return 'confirmed';
  return cycle.some((file) => nodes.get(file)?.nest?.usesForwardRef) ? 'suggestion' : 'probable';
}

/** Regla 4 — Dependencias circulares. Reporta cada ciclo una sola vez. */
export function checkCircularDeps(nodes: FileNode[]): Violation[] {
  const nodeByPath = new Map(nodes.map((n) => [n.path, n]));
  const graph = new Map(nodes.map((n) => [n.path, n.internalImports.filter((i) => nodeByPath.has(i))]));

  return findCycles(graph).map((cycle) => {
    const evidence = nodeByPath.get(cycle[0])?.dependencies?.find((d) => d.resolvedPath === cycle[1] && !d.typeOnly);
    return toViolation({
      rule: RULE,
      file: cycle[0],
      line: evidence?.line,
      message: { code: 'rule.cycle', params: { p0: cycle.length - 1 } },
      detail: cycle.join(' → '),
      confidence: certaintyOf(cycle, nodeByPath),
      // Basta con suprimir una de sus aristas.
      isSuppressed: cycle.slice(1).some((to, i) => isEdgeSuppressed(nodeByPath.get(cycle[i]), to)),
    });
  });
}
