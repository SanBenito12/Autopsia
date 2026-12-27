import { ScanResult, Violation } from '../../domain/types';

const IMPORT_PREFIX = 'importa ';

/** Archivo importado, según el texto canónico del detalle ("importa <archivo>"). */
const importedFile = (detail: string): string | undefined =>
  detail.startsWith(IMPORT_PREFIX) ? detail.slice(IMPORT_PREFIX.length) : undefined;

/** Límite entre features: la ruta importada viaja en los parámetros del diagnóstico. */
function boundaryTarget({ diagnostic, detail }: Violation): string | undefined {
  const { code, params } = diagnostic?.detail ?? {};
  const target = params?.p1 ?? (code === 'rule.import' ? params?.p0 : undefined);
  return typeof target === 'string' ? target : importedFile(detail ?? '');
}

/** "a → b → a" son las aristas a|b y b|a. */
function cycleEdges(chain: string[]): string[] {
  return chain.slice(1).map((target, i) => `${chain[i]}|${target}`);
}

function edgesOf(violation: Violation): string[] {
  const { rule, file, detail = '' } = violation;
  if (rule === 'circular-deps') return cycleEdges(detail.split(' → '));
  if (rule !== 'dependency-direction' && rule !== 'feature-boundaries') return [];
  const target = rule === 'feature-boundaries' ? boundaryTarget(violation) : importedFile(detail);
  return target ? [`${file}|${target}`] : [];
}

/**
 * Aristas (origen|destino) del grafo que corresponden a violaciones. Las
 * reglas sobre imports externos no generan aristas internas.
 */
export const violationEdges = (result: ScanResult): string[] => [...new Set(result.violations.flatMap(edgesOf))];
