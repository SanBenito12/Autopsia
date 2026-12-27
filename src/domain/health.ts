import { ScanResult } from './types';

/** Evidencia de salud por capa. Un archivo cuenta una sola vez, también con deuda aceptada. */
export function affectedByLayer(result: Pick<ScanResult, 'violations' | 'tolerated' | 'graph'>): Record<string, number> {
  const dirty = new Set([...result.violations, ...(result.tolerated ?? [])].map(v => v.file));
  const counts = new Map<string, number>();
  for (const node of result.graph) {
    if (node.layer && dirty.has(node.path)) counts.set(node.layer, (counts.get(node.layer) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

/** Porcentaje de archivos sin violaciones en cada capa. */
export function computeHealth(result: Pick<ScanResult, 'violations' | 'filesByLayer' | 'graph'>): Record<string, number> {
  const counts = affectedByLayer(result);
  return Object.fromEntries(Object.entries(result.filesByLayer).map(([layer, total]) => {
    if (total === 0) return [layer, 100];
    const dirty = counts[layer] ?? 0;
    return [layer, Math.round(((total - dirty) / total) * 100)];
  }));
}
