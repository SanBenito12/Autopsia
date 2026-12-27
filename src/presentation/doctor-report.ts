import { DoctorIssue, DoctorReport } from '../application/doctor';
import { present, t } from '../shared/i18n';
import { locationOf } from './report/style';

const MAX_ISSUES = 10;

function issueLines(issue: DoctorIssue): string[] {
  const { message, detail } = present(issue);
  return [
    `\n[${issue.code}] ${locationOf(issue)} ${message}`,
    ...(detail ? [detail] : []),
    ...(issue.matches ? [t('doctor.matches', { p0: JSON.stringify(issue.matches) })] : []),
    t(issue.recommendationCode),
  ];
}

function warningLines(warnings: DoctorIssue[]): string[] {
  if (warnings.length === 0) return [];
  return [
    `\n${t('doctor.warnings', { p0: warnings.length })}`,
    ...warnings.map((warning) => `[${warning.code}] ${present(warning).message}`),
    t('doctor.smellFix'),
  ];
}

export function printDoctor(report: DoctorReport): void {
  const { issues, warnings, detected, totalFiles, coverage } = report;
  const folders = detected.map((layer) => `${layer.name}: ${layer.folders.join(', ')}`).join('; ');
  console.log([
    t('doctor.title', { p0: report.root }),
    t('doctor.config', { p0: report.configPath }),
    t('doctor.tsconfig', { p0: report.tsconfigPath }),
    `TypeScript: ${report.typescriptVersion}`,
    t('doctor.coverage', { p0: totalFiles, p1: coverage?.classifiedFiles ?? 'N/A' }),
    t('doctor.detected', { p0: folders || '—' }),
    report.status === 'ready' ? t('doctor.ready') : t('doctor.incomplete', { p0: issues.length }),
    ...issues.slice(0, MAX_ISSUES).flatMap(issueLines),
    ...(issues.length > MAX_ISSUES ? [t('doctor.more')] : []),
    ...warningLines(warnings),
  ].join('\n'));
}
