import { matchingLayers } from './classifier';
import { validateConfig } from './config-validation';
import { AnalysisCoverage, AnalysisIssue, AutopsiaConfig, Dependency, FileNode, ScanResult } from './types';
import { toIssue } from './violation';

/** `vite.config.ts` prepara una herramienta: se revisa, pero no pertenece a ninguna capa. */
const TOOL_CONFIG = /\.config\.[cm]?ts$/i;

function layerIssues(node: FileNode, matches: string[]): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  if (!node.layer && !TOOL_CONFIG.test(node.path)) issues.push(toIssue({ kind: 'unclassified-file', file: node.path, message: { code: 'analysis.unclassified', params: {} } }));
  if (matches.length > 1) {
    issues.push(toIssue({
      kind: 'ambiguous-layer',
      file: node.path,
      message: { code: 'analysis.ambiguous', params: { p0: matches.join(', ') } },
      detail: { code: 'analysis.first', params: { p0: matches[0] } },
    }));
  }
  return issues;
}

const isUnresolved = (d: Dependency): boolean => !d.unanalyzable && !d.external && !d.resolved;

function dependencyIssues(node: FileNode): AnalysisIssue[] {
  return (node.dependencies ?? []).filter((d) => d.unanalyzable || isUnresolved(d)).map((d) => toIssue({
    kind: d.unanalyzable ? 'unanalyzable-import' : 'unresolved-import',
    file: node.path,
    line: d.line,
    message: { code: d.unanalyzable ? 'analysis.computed' : 'analysis.unresolved', params: { p0: d.specifier } },
    detail: { code: 'analysis.line', params: { p0: d.kind, p1: d.line } },
  }));
}

/** Cuánto del proyecto quedó realmente comprobado, y qué lo impide. */
export function computeAnalysisCoverage(
  graph: FileNode[],
  config: AutopsiaConfig,
  configIssues: AnalysisIssue[] = validateConfig(config),
): AnalysisCoverage {
  const matches = graph.map((node) => matchingLayers(node.path, config));
  const dependencies = graph.flatMap((node) => node.dependencies ?? []);
  const hasLayers = (config.layers ?? []).length > 0;
  const issues = [
    ...configIssues,
    ...(graph.length === 0 ? [toIssue({ kind: 'empty-project', message: { code: 'analysis.empty', params: {} } })] : []),
    ...graph.flatMap((node, i) => [...(hasLayers ? layerIssues(node, matches[i]) : []), ...dependencyIssues(node)]),
  ];
  const classifiedFiles = graph.filter((node) => node.layer || TOOL_CONFIG.test(node.path)).length;
  return {
    classifiedFiles,
    unclassifiedFiles: graph.length - classifiedFiles,
    totalDependencies: dependencies.length,
    unanalyzableDependencies: dependencies.filter((d) => d.unanalyzable).length,
    resolvedInternalDependencies: dependencies.filter((d) => !d.unanalyzable && !d.external && d.resolved).length,
    unresolvedInternalDependencies: dependencies.filter(isUnresolved).length,
    configErrors: configIssues.length,
    ambiguousFiles: matches.filter((layers) => layers.length > 1).length,
    complete: issues.length === 0,
    issues,
  };
}

/** Porcentaje de archivos asignados a una capa, con un decimal. */
export function analysisCoveragePercent(result: Pick<ScanResult, 'totalFiles' | 'analysis'>): number {
  if (result.totalFiles === 0) return 0;
  return Math.round(((result.analysis?.classifiedFiles ?? result.totalFiles) / result.totalFiles) * 1000) / 10;
}
