import { ScanResult } from './types';

/** Porcentaje de archivos sin violaciones en cada capa. */
export function computeHealth(result: Pick<ScanResult, 'violations' | 'filesByLayer' | 'graph'>): Record<string, number> {
  const dirtyFiles = new Set(result.violations.map((v) => v.file));
  return Object.fromEntries(Object.entries(result.filesByLayer).map(([layer, total]) => {
    if (total === 0) return [layer, 100];
    const dirty = result.graph.filter((n) => n.layer === layer && dirtyFiles.has(n.path)).length;
    return [layer, Math.round(((total - dirty) / total) * 100)];
  }));
}
