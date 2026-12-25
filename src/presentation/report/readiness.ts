import chalk from 'chalk';
import { CLEAN_CODE_RULES } from '../../domain/readiness';
import { FeatureHealth, PhaseStatus, ProjectReadiness, RemediationPriority, RemediationStep, ScanResult } from '../../domain/types';
import { t } from '../../shared/i18n';
import { boldFor, healthBar, Paint } from './style';

const MAX_FEATURES = 8;
const PHASE_ICONS: Record<PhaseStatus, string> = { pass: chalk.green('✔'), warn: chalk.yellow('⚠'), fail: chalk.red('✖') };
const PRIORITY_PAINT: Record<RemediationPriority, Paint> = { critical: chalk.red.bold, high: chalk.yellow.bold, medium: chalk.cyan };

function verdictLines({ cleanArchVerdict, cleanCodeVerdict }: ProjectReadiness, { violations, tolerated = [] }: ScanResult): string[] {
  const architecture = boldFor(cleanArchVerdict === 'verified', cleanArchVerdict === 'failing')(t(`report.verdict.${cleanArchVerdict}`));
  if (!cleanCodeVerdict) return [`  ${architecture}`];
  const findings = [...violations, ...tolerated].filter((v) => CLEAN_CODE_RULES.has(v.rule)).length;
  const paint = boldFor(cleanCodeVerdict === 'clean', cleanCodeVerdict === 'failing');
  return [`  ${architecture}`, `  ${paint(t(`report.cleanCode.${cleanCodeVerdict}`, { p0: findings }))}`];
}

const phaseLines = ({ phases }: ProjectReadiness): string[] => phases.map(({ id, status, issuesCount }) => {
  const count = issuesCount > 0 ? chalk.gray(`(${issuesCount})`) : '';
  return `    ${PHASE_ICONS[status]} ${t(`report.phase.${id}`).padEnd(30)} ${count}`;
});

function featureLine({ name, files, layers, healthPercent, architectureViolations, uiWarnings }: FeatureHealth): string {
  const notes = [
    ...(architectureViolations > 0 ? [t('report.featureArchIssues', { p0: architectureViolations })] : []),
    ...(uiWarnings > 0 ? [t('report.featureUiIssues', { p0: uiWarnings })] : []),
  ].join(', ');
  const summary = `(${files} · ${layers.join(', ') || '—'}${notes && ` · ${notes}`})`;
  return `  ${name.padEnd(16)} ${healthBar(healthPercent, 10)} ${chalk.gray(summary)}`;
}

function stepLine({ id, priority, count, filesCount, affectedFlows }: RemediationStep): string {
  const flows = affectedFlows.length > 0 ? chalk.gray(` [${affectedFlows.join(', ')}]`) : '';
  return `  ${PRIORITY_PAINT[priority](t(`report.remediation.${id}`, { p0: count, p1: filesCount }))}${flows}`;
}

/** Título, filas y separación; nada si no hay filas. */
const block = (title: string, rows: string[]): string[] => rows.length > 0 ? [chalk.bold(title), ...rows, ''] : [];

export function readinessSection(result: ScanResult): string[] {
  const { readiness } = result;
  if (!readiness) return [];
  return [
    chalk.bold(t('report.readinessTitle')),
    ...verdictLines(readiness, result),
    ...phaseLines(readiness),
    chalk.gray(t('report.staticScope')),
    '',
    ...block(t('report.featuresTitle'), readiness.features.slice(0, MAX_FEATURES).map(featureLine)),
    ...block(t('report.remediationTitle'), (readiness.remediationPlan ?? []).map(stepLine)),
  ];
}
