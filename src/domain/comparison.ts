import { applyBaseline, toEntry } from './baseline';
import { analysisCoveragePercent } from './coverage';
import { ReportComparison, ScanResult, Violation } from './types';

const coverageOf = (result: ScanResult): number | null =>
  result.totalFiles > 0 && result.analysis ? analysisCoveragePercent(result) : null;

const debtOf = (result: ScanResult): Violation[] => [...result.violations, ...(result.tolerated ?? [])];

/** Compare all unsuppressed debt, including baseline-tolerated violations. */
export function compareReports(previous: ScanResult, current: ScanResult): ReportComparison {
  const before = debtOf(previous);
  const after = debtOf(current);
  const split = (a: Violation[], b: Violation[]) => applyBaseline(a, { version: 1, updatedAt: '', violations: b.map(toEntry) });
  const changes = split(after, before);
  const oldCoverage = coverageOf(previous);
  const newCoverage = coverageOf(current);
  return {
    added: changes.fresh,
    persistent: changes.tolerated,
    resolved: split(before, after).fresh,
    coverage: {
      previous: oldCoverage,
      current: newCoverage,
      delta: oldCoverage === null || newCoverage === null ? null : Math.round((newCoverage - oldCoverage) * 10) / 10,
    },
  };
}

type Unknown = Record<string, unknown>;
const isObject = (value: unknown): value is Unknown => !!value && typeof value === 'object';
const isText = (value: unknown): value is string => typeof value === 'string';

const isViolation = (value: unknown): boolean =>
  isObject(value) && isText(value.rule) && isText(value.file) && isText(value.message) &&
  (value.detail === undefined || isText(value.detail)) && (value.severity === 'error' || value.severity === 'warning');
const isViolationList = (value: unknown): boolean => Array.isArray(value) && value.every(isViolation);

function hasValidCoverage(analysis: unknown, totalFiles: number): boolean {
  if (analysis === undefined) return true;
  const classified = isObject(analysis) ? analysis.classifiedFiles : undefined;
  return Number.isInteger(classified) && Number(classified) >= 0 && Number(classified) <= totalFiles;
}

/** ¿Es un reporte JSON de Autopsia? Solo mira lo que la comparación usa. */
export function isScanReport(value: unknown): value is ScanResult {
  if (!isObject(value) || !Number.isInteger(value.totalFiles) || Number(value.totalFiles) < 0) return false;
  return isViolationList(value.violations) &&
    (value.tolerated === undefined || isViolationList(value.tolerated)) &&
    hasValidCoverage(value.analysis, Number(value.totalFiles));
}
