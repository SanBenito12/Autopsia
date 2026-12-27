import chalk from 'chalk';
import { TestStrengthReport } from '../application/test-strength';
import { TestedChange } from '../domain/test-strength';
import { t } from '../shared/i18n';
import { boldFor } from './report/style';

const GOOD_PERCENT = 80;

const describe = ({ before, after }: TestedChange): string =>
  after ? `${before}  ${chalk.gray('→')}  ${after}` : t('strength.without', { p0: before });

function missedLines(changes: TestedChange[]): string[] {
  if (changes.length === 0) return [];
  return [
    `\n  ${chalk.yellow(t('strength.missed'))}`,
    ...changes.flatMap((change) => [`    ${chalk.cyan(`${change.file}:${change.line}`)}`, `      ${describe(change)}`]),
  ];
}

function untestedLines(changes: TestedChange[]): string[] {
  const files = [...new Set(changes.map(({ file }) => file))];
  return files.length > 0 ? [`\n  ${chalk.yellow(t('strength.untested'))}`, ...files.map((file) => `    ${chalk.cyan(file)}`)] : [];
}

export function printTestStrength({ score, changes, possible, timedOut }: TestStrengthReport): void {
  const only = (outcome: TestedChange['outcome']) => changes.filter((change) => change.outcome === outcome);
  const summary = t('strength.score', { p0: score.detected, p1: score.total, p2: score.percent });
  const isPartial = possible > changes.length;
  console.log([
    `\n${chalk.bold(t('strength.title'))}\n`,
    `  ${boldFor(score.percent >= GOOD_PERCENT, score.detected === 0)(summary)}`,
    ...missedLines(only('missed')),
    ...untestedLines(only('untested')),
    '',
    ...(isPartial ? [chalk.gray(t(timedOut ? 'strength.outOfTime' : 'strength.partial', { p0: changes.length, p1: possible }))] : []),
    `${chalk.gray(t('strength.scope'))}\n`,
  ].join('\n'));
}
