import { FindingGroup, VerdictState } from '../domain/verdict';
import { ScanResult, Violation } from '../domain/types';
import { present, t, titleOf } from '../shared/i18n';
import { locationOf } from './report/style';
import { quickJudgement, sharedAdvice } from './report/summary';
import { reasonText, sourceText, stackText } from './verdict-text';

const MAX_VIOLATIONS = 50;
const LISTED = 3;
const ICONS: Record<VerdictState, string> = { ready: '✅', 'not-ready': '❌', review: '🔎', unchecked: '⚠️' };

/** GitHub corta el comando en saltos de línea e interpreta % , y : en las propiedades. */
const escapeData = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text: string) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
/** Un nombre de archivo o un mensaje no debe convertirse en HTML dentro del resumen. */
const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, ' ');
const escapeCell = (text: string) => escapeText(text).replace(/\|/g, '\\|');

export function printGitHubAnnotations(violations: Violation[]): void {
  for (const violation of violations) {
    const { message, detail } = present(violation);
    const text = detail ? `${message} — ${detail}` : message;
    const place = `file=${escapeProperty(violation.file)},line=${violation.line ?? 1}`;
    console.log(`::${violation.severity} ${place},title=Autopsia: ${violation.rule}::${escapeData(text)}`);
  }
}

/** Lo primero que hay que arreglar, con sus primeros sitios. */
function todoItem({ code, rule, violations }: FindingGroup): string[] {
  const places = violations.slice(0, LISTED).map((violation) => `\`${locationOf(violation)}\``);
  const rest = violations.length - places.length;
  const title = violations.length === 1 ? present(violations[0]).message : `${titleOf(code, rule)} (${violations.length})`;
  const advice = sharedAdvice(violations);
  return [`- **${escapeText(title)}**<br>${places.join(', ')}${rest > 0 ? ` ${t('todo.more', { p0: rest })}` : ''}${advice ? `<br>${escapeText(advice)}` : ''}`];
}

const folded = (title: string, body: string[]): string[] => ['<details>', `<summary>${title}</summary>`, '', ...body, '', '</details>', ''];

function findingsTable(violations: Violation[]): string[] {
  if (violations.length === 0) return [];
  const rows = violations.slice(0, MAX_VIOLATIONS).map((v) => `| \`${locationOf(v)}\` | ${escapeCell(present(v).message)} | \`${v.rule}\` |`);
  const rest = violations.length - rows.length;
  const columns = [t('github.place'), t('github.problem'), t('github.rule')];
  return folded(`${t('todo.runAll')} (${violations.length})`, [
    `| ${columns.join(' | ')} |`, '| :--- | :--- | :--- |', ...rows, ...(rest > 0 ? ['', t('todo.more', { p0: rest })] : []),
  ]);
}

function layersTable({ healthByLayer, filesByLayer, analysis }: ScanResult): string[] {
  const layers = Object.entries(healthByLayer);
  if (layers.length === 0) return [];
  const isPartial = analysis?.complete === false;
  return folded(t('github.layers'), [
    `| ${[t('github.layer'), t('github.files'), t('github.clean')].join(' | ')} |`, '| :--- | ---: | ---: |',
    ...layers.map(([layer, percent]) => `| \`${layer}\` | ${filesByLayer[layer] ?? 0} | ${isPartial ? '—' : `${percent}%`} |`),
  ]);
}

/** Resumen en Markdown para la página del job de GitHub Actions: el mismo orden que la app. */
export function githubSummary(result: ScanResult): string {
  const judged = quickJudgement(result);
  const { verdict } = judged;
  const todos = verdict.groups.filter(({ weight }) => weight !== 'later').slice(0, LISTED);
  const about = [stackText(judged), sourceText(judged)].filter(Boolean);
  return [
    `## ${ICONS[verdict.state]} ${t(`verdict.${verdict.state}`)}`,
    '',
    reasonText(judged),
    '',
    ...(about.length > 0 ? [`<sub>${escapeText(about.join('. '))}</sub>`, ''] : []),
    ...(todos.length > 0 ? [`### ${t('todo.title')}`, '', ...todos.flatMap(todoItem), ''] : []),
    ...findingsTable(verdict.groups.flatMap(({ violations }) => violations)),
    ...layersTable(result),
    '',
  ].join('\n');
}
