import chalk from 'chalk';
import { ScanResult, Violation } from '../../domain/types';
import { present, t } from '../../shared/i18n';
import { groupBy, locationOf } from './style';

const TOP_FILES = 5;

function violationLines(violation: Violation): string[] {
  const { message, detail } = present(violation);
  return [
    `    ${chalk.cyan(locationOf(violation))}`,
    `      ${message}`,
    ...(detail ? [chalk.gray(`      ↳ ${detail}`)] : []),
  ];
}

/** Las reglas configuradas como "warning" se reportan en amarillo y no fallan --ci. */
function ruleBlock([rule, violations]: [string, Violation[]]): string[] {
  const isWarning = violations.every((v) => v.severity === 'warning');
  const header = isWarning ? chalk.bold.yellow(`  ⚠ ${rule}`) : chalk.bold.red(`  ✖ ${rule}`);
  return [header + chalk.gray(t('report.violations', { p0: violations.length })), ...violations.flatMap(violationLines), ''];
}

/** Toleradas por el baseline: en gris, no cuentan para --ci. */
function toleratedBlock(tolerated: Violation[]): string[] {
  if (tolerated.length === 0) return [];
  return [chalk.gray(t('report.tolerated', { p0: tolerated.length })), ...tolerated.map((v) => chalk.gray(`    ${v.file} · ${v.rule}`)), ''];
}

function topFilesBlock(byFile: Map<string, Violation[]>): string[] {
  const top = [...byFile].sort(([, a], [, b]) => b.length - a.length).slice(0, TOP_FILES);
  if (top.length < 2) return [];
  return [chalk.bold(t('report.top')), ...top.map(([file, found]) => `    ${chalk.red(String(found.length).padStart(2))}  ${file}`), ''];
}

function totalLine({ violations, tolerated }: ScanResult, files: number): string {
  if (!tolerated) {
    return chalk.bold(t('report.total', { p0: chalk.red(violations.length + t('report.violationSuffix')), p1: files }));
  }
  const fresh = violations.length > 0 ? chalk.red(t('report.new', { p0: violations.length })) : chalk.green(t('report.zero'));
  return chalk.bold(`  Total: ${fresh} · ${chalk.gray(t('report.toleratedCount', { p0: tolerated.length }))}`);
}

export function violationsSection(result: ScanResult): string[] {
  const { violations, tolerated = [], suppressedCount, analysis } = result;
  const suppressed = suppressedCount ? [chalk.gray(t('report.suppressed', { p0: suppressedCount }))] : [];
  if (violations.length === 0 && tolerated.length === 0) {
    const clean = analysis?.complete === false ? chalk.yellow.bold(t('report.cleanIncomplete')) : chalk.green.bold(t('report.clean'));
    return [clean, ...suppressed, ''];
  }
  const byFile = groupBy(violations, (v) => v.file);
  return [
    ...[...groupBy(violations, (v) => v.rule)].flatMap(ruleBlock),
    ...toleratedBlock(tolerated),
    ...topFilesBlock(byFile),
    totalLine(result, byFile.size),
    ...suppressed,
    '',
  ];
}
