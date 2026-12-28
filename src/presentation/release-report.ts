import chalk from 'chalk';
import { blocks } from '../domain/confidence';
import { ReleaseReport, ReleaseState, ReleaseStep } from '../domain/release';
import { countsOf } from '../domain/verdict';
import { present, t } from '../shared/i18n';
import { countsText } from '../shared/i18n/counts';

/** Nada va en verde: comparar ramas no demuestra que lo que se publica funcione. */
const COLORS: Record<ReleaseState, typeof chalk.green> = {
  nothing: chalk.white, clear: chalk.white, behind: chalk.yellow, conflicts: chalk.red, problems: chalk.red,
};
const LISTED = 8;

/** Una lista larga se corta: lo importante es lo que hay que hacer. */
const listed = (items: string[], limit = LISTED): string[] =>
  items.length > limit ? [...items.slice(0, limit), chalk.gray(t('release.more', { p0: items.length - limit }))] : items;

const block = (title: string, items: string[]): string[] => items.length === 0 ? [] : [`  ${title}`, ...listed(items).map((item) => `    ${item}`), ''];

function changeLines({ from, to, incoming, missing, isBehind, isEmpty }: ReleaseReport): string[] {
  const title = ({ title: text }: { title: string }): string => chalk.gray(`· ${text}`);
  const onlyMerges = !isBehind && !isEmpty && missing.length > 0;
  return [
    ...(incoming.length > 0 ? [`  ${t('release.incoming', { p0: incoming.length })}`, ''] : []),
    ...(isBehind && missing.length > 0 ? block(t('release.missing', { p0: missing.length, p1: to.name }), missing.map(title)) : []),
    ...(onlyMerges ? [`  ${chalk.gray(t('release.onlyMerges', { p0: from.name }))}`, ''] : []),
  ];
}

const conflictLines = ({ from, to, conflicts }: ReleaseReport): string[] => block(t('release.conflicts'), conflicts.map(({ file, incoming, existing }) => [
  chalk.red(file),
  ...(existing ? [chalk.gray(`      ${t('release.side', { p0: to.name, p1: existing.title })}`)] : []),
  ...(incoming ? [chalk.gray(`      ${t('release.side', { p0: from.name, p1: incoming.title })}`)] : []),
].join('\n')));

function problemLines({ added, resolved, conflicts, isEmpty }: ReleaseReport): string[] {
  if (isEmpty) return [];
  const blocking = added.filter(blocks);
  const rows = blocking.map((violation) => `${chalk.red('✖')} ${violation.file}${violation.line ? `:${violation.line}` : ''}  ${present(violation).message}`);
  const summary = added.length > 0 ? t('release.added', { p0: countsText(countsOf(added)) }) : t('release.noneAdded');
  return [
    `  ${summary}${resolved > 0 ? `. ${t('release.resolved', { p0: resolved })}` : ''}`,
    ...listed(rows).map((row) => `    ${row}`),
    ...(conflicts.length > 0 ? [chalk.gray(`    ${t('release.excluded')}`)] : []),
    '',
  ];
}

const stepLines = (step: ReleaseStep, index: number): string[] => [
  `  ${chalk.bold(`${index + 1}.`)} ${t(step.code, step.params)}`,
  ...step.commands.map((command) => chalk.cyan(`       ${command}`)),
  ...(step.link ? [chalk.gray(`       ${step.link}`)] : []),
];

export function printRelease(report: ReleaseReport): void {
  const { from, to, state, conflicts, added, steps, preparation } = report;
  const params = { p0: from.name, p1: to.name, p2: conflicts.length, p3: added.filter(blocks).length };
  console.log([
    `\n  ${chalk.bold(t('release.title', params))}`,
    `  ${COLORS[state].bold(t(`release.state.${state}`, params))}\n`,
    ...changeLines(report),
    ...conflictLines(report),
    ...problemLines(report),
    ...block(t('release.variables'), preparation.variables),
    ...block(t('release.routes'), preparation.removedRoutes),
    ...block(t('release.migrations'), preparation.migrations),
    ...(steps.length > 0 ? [`  ${chalk.bold(t('release.steps'))}`, ...steps.flatMap(stepLines), ''] : []),
    `  ${chalk.gray(t('release.readOnly'))}\n`,
  ].join('\n'));
}
