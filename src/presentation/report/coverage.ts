import chalk from 'chalk';
import { analysisCoveragePercent } from '../../domain/coverage';
import { AnalysisCoverage, AnalysisIssue, AnalysisIssueKind, ScanResult } from '../../domain/types';
import { present, t } from '../../shared/i18n';
import { healthBar, locationOf } from './style';

const EXAMPLES = 5;
const LOW_COVERAGE = 50;

/** Orden en que conviene resolver los problemas. */
const issueLabels = (): Partial<Record<AnalysisIssueKind, string>> => ({
  'tsconfig-error': 'tsconfig',
  'empty-project': t('report.empty'),
  'unanalyzable-import': t('report.unanalyzable'),
  'unclassified-file': t('report.unclassified'),
  'unresolved-import': t('report.unresolved'),
  'ambiguous-layer': t('report.ambiguous'),
  'invalid-config': t('report.config'),
});

const formatPercent = (value: number): string => Number.isInteger(value) ? String(value) : value.toFixed(1);

function issueLines(issue: AnalysisIssue): string[] {
  const location = issue.file ? `${chalk.cyan(locationOf(issue))} · ` : '';
  const help = issue.kind === 'tsconfig-error' ? [`      ${issue.detail ?? ''}`, `      ${t('doctor.tsconfigFix')}`] : [];
  return [`      ${location}${present(issue).message}`, ...help];
}

const moreLine = (total: number): string[] => total > EXAMPLES ? [chalk.gray(t('report.more', { p0: total - EXAMPLES }))] : [];

function issueGroups(issues: AnalysisIssue[]): string[] {
  return Object.entries(issueLabels()).flatMap(([kind, label]) => {
    const group = issues.filter((issue) => issue.kind === kind);
    if (group.length === 0) return [];
    return [chalk.bold(`    ${label} — ${group.length}`), ...group.slice(0, EXAMPLES).flatMap(issueLines), ...moreLine(group.length)];
  });
}

function pendingLines(analysis: AnalysisCoverage, totalFiles: number, percent: number): string[] {
  const isLow = percent < LOW_COVERAGE;
  const partial = isLow ? t('report.insufficient') : t('report.incomplete');
  const status = totalFiles === 0 ? t('report.emptyStatus') : partial;
  const paint = isLow ? chalk.red.bold : chalk.yellow.bold;
  return [paint(t('report.issues', { p0: status, p1: analysis.issues.length })), ...issueGroups(analysis.issues)];
}

function smellLines(smells: AnalysisIssue[]): string[] {
  if (smells.length === 0) return [];
  return [
    chalk.yellow.bold(t('report.smellsTitle', { p0: smells.length })),
    ...smells.slice(0, EXAMPLES).map((smell) => `      ${present(smell).message}`),
    ...moreLine(smells.length),
  ];
}

export function coverageSection(result: ScanResult): string[] {
  const { analysis, totalFiles, configWarnings = [] } = result;
  if (!analysis) return [];
  const percent = analysisCoveragePercent(result);
  return [
    chalk.bold(t('report.coverageTitle')),
    t('report.coverage', { p0: formatPercent(percent).padStart(5) }) + t('report.fraction', { p0: analysis.classifiedFiles, p1: totalFiles }),
    t('report.internal', { p0: String(analysis.resolvedInternalDependencies).padStart(5) }) +
      t('report.unresolvedCount', { p0: analysis.unresolvedInternalDependencies }),
    ...(analysis.complete ? [chalk.green.bold(t('report.complete'))] : pendingLines(analysis, totalFiles, percent)),
    ...smellLines(configWarnings),
    '',
  ];
}

/** La salud solo describe archivos que sí pertenecen a una capa. */
export function healthSection({ healthByLayer, filesByLayer, graph, analysis }: ScanResult): string[] {
  const rows = Object.entries(healthByLayer).map(([layer, percent]) => {
    const files = filesByLayer[layer] ?? 0;
    if (files && analysis?.complete === false) return `  ${layer.padEnd(16)} — ${t('report.files', { p0: files })}`;
    const health = files === 0 ? chalk.gray(t('report.na')) : `${healthBar(percent, 20)} ${chalk.gray(t('report.files', { p0: files }))}`;
    return `  ${layer.padEnd(16)} ${health}`;
  });
  const unclassified = graph.filter((node) => node.layer === null).length;
  return [
    chalk.bold(t('report.health')),
    ...rows,
    ...(unclassified > 0 ? [chalk.gray(t('report.unassigned', { p0: unclassified }))] : []),
    '',
  ];
}
