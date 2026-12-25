import chalk from 'chalk';
import { ReportComparison, ScanResult } from '../../domain/types';
import { present, t } from '../../shared/i18n';
import { coverageSection, healthSection } from './coverage';
import { readinessSection } from './readiness';
import { locationOf } from './style';
import { violationsSection } from './violations';

export function printReport(result: ScanResult): void {
  console.log([
    '',
    chalk.bold(t('report.title')),
    chalk.gray(t('report.analyzed', { p0: result.root, p1: result.totalFiles })),
    '',
    ...healthSection(result),
    ...coverageSection(result),
    ...readinessSection(result),
    ...violationsSection(result),
  ].join('\n'));
}

const percent = (value: number | null): string => value === null ? 'N/A' : `${value}%`;

export function printComparison({ added, resolved, persistent, coverage }: ReportComparison): void {
  const { previous, current, delta } = coverage;
  const points = delta === null ? 'N/A' : t('compare.points', { p0: delta > 0 ? '+' : '', p1: delta });
  const rows = [
    ...added.map((violation) => ({ label: t('compare.new'), violation })),
    ...resolved.map((violation) => ({ label: t('compare.resolved'), violation })),
  ];
  console.log([
    t('compare.summary', { p0: added.length, p1: resolved.length, p2: persistent.length }),
    t('compare.coverage', { p0: percent(previous), p1: percent(current), p2: points }),
    ...rows.map(({ label, violation }) => `    ${label}: ${locationOf(violation)} · ${violation.rule} · ${present(violation).message}`),
    '',
  ].join('\n'));
}
