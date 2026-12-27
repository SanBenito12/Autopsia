import { analysisCoveragePercent } from '../domain/coverage';
import { CleanArchVerdict, FeatureHealth, PhaseStatus, ProjectReadiness, ScanResult, Violation } from '../domain/types';
import { present } from '../shared/i18n';
import { locationOf } from './report/style';

const MAX_FEATURES = 12;
const MAX_VIOLATIONS = 20;
const PHASE_ICONS: Record<PhaseStatus, string> = { pass: '✅', warn: '⚠️', fail: '❌' };
const VERDICTS: Record<CleanArchVerdict, string> = {
  verified: '✅ Verified', failing: '❌ Failing', partial: '⚠️ partial', unverified: '⚠️ unverified',
};

/** GitHub corta el comando en saltos de línea e interpreta % , y : en las propiedades. */
const escapeData = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text: string) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
const escapeCell = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function printGitHubAnnotations(violations: Violation[]): void {
  for (const violation of violations) {
    const { message, detail } = present(violation);
    const text = detail ? `${message} — ${detail}` : message;
    const place = `file=${escapeProperty(violation.file)},line=${violation.line ?? 1}`;
    console.log(`::${violation.severity} ${place},title=Autopsia: ${violation.rule}::${escapeData(text)}`);
  }
}

function metricRows(result: ScanResult): string[] {
  const { violations, tolerated = [], readiness } = result;
  const incomplete = result.analysis?.complete === false;
  return [
    `| **Files Scanned** | ${result.totalFiles} |`,
    `| **Architectural Coverage** | ${analysisCoveragePercent(result)}% |`,
    ...(incomplete ? ['| **Analysis** | ⚠️ Incomplete |'] : []),
    `| **New Violations** | ${violations.length === 0 ? (incomplete ? '0' : '✅ 0') : `❌ ${violations.length}`} |`,
    ...(tolerated.length > 0 ? [`| **Tolerated Baseline Debt** | ⊘ ${tolerated.length} |`] : []),
    ...(readiness ? [`| **Clean Architecture** | ${VERDICTS[readiness.cleanArchVerdict]} |`] : []),
  ];
}

const featureRow = ({ name, files, layers, healthPercent, architectureViolations, uiWarnings }: FeatureHealth): string =>
  `| \`${name}\` | ${files} | ${layers.join(', ') || '—'} | ${healthPercent}% | ${architectureViolations} arch / ${uiWarnings} UI |`;

function readinessTables({ phases, features }: ProjectReadiness): string[] {
  const phaseRows = phases.map((p) => `| **${p.id}** | ${PHASE_ICONS[p.status]} ${p.status} (${p.issuesCount}) |`);
  const table = ['### Readiness Phases', '| Phase | Status |', '| :--- | :--- |', ...phaseRows, ''];
  if (features.length === 0) return table;
  return [
    ...table,
    '### Flow / Feature Health',
    '| Flow | Files | Layers | Health | Issues |',
    '| :--- | :---: | :--- | :---: | :--- |',
    ...features.slice(0, MAX_FEATURES).map(featureRow),
    '',
  ];
}

function violationTable(violations: Violation[]): string[] {
  if (violations.length === 0) return [];
  const rows = violations.slice(0, MAX_VIOLATIONS)
    .map((v) => `| \`${v.rule}\` | \`${locationOf(v)}\` | ${escapeCell(present(v).message)} |`);
  const rest = violations.length - rows.length;
  return ['### Violations Found', '| Rule | File | Message |', '| :--- | :--- | :--- |', ...rows,
    ...(rest > 0 ? ['', `*... and ${rest} more violations.*`] : [])];
}

/** Resumen en Markdown para la página del job de GitHub Actions. */
export function githubSummary(result: ScanResult): string {
  return [
    '## 🔬 Autopsia Architecture Report',
    '',
    '| Metric | Value |',
    '| :--- | :--- |',
    ...metricRows(result),
    '',
    '### Layer Health',
    '| Layer | Health Score |',
    '| :--- | :--- |',
    ...Object.entries(result.healthByLayer).map(([layer, score]) => `| \`${layer}\` | ${result.analysis?.complete === false ? '—' : score + '%'} |`),
    '',
    ...(result.readiness ? readinessTables(result.readiness) : []),
    ...violationTable(result.violations),
    '',
    '',
  ].join('\n');
}
