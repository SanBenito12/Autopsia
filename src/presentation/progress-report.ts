import chalk from 'chalk';
import { CheckStatus, GoalProgress, ProgressCheck, ProgressReport } from '../domain/progress';
import { format, t } from '../shared/i18n';
import { healthBar } from './report/style';

const ICONS: Record<CheckStatus, string> = { done: chalk.green('✔'), broken: chalk.red('✖'), missing: chalk.gray('○') };

const nameOf = ({ kind, target }: ProgressCheck): string => t(`progress.kind.${kind}`, { p0: target }).trim();

function checkLine(check: ProgressCheck): string {
  const reason = check.reason ? chalk.gray(` · ${format(check.reason.code, check.reason.params)}`) : '';
  return `    ${ICONS[check.status]} ${nameOf(check)}${reason}`;
}

/** Una meta terminada ocupa una línea; de las demás se enseña qué falta. */
function goalLines({ name, percent, checks, done, total }: GoalProgress): string[] {
  const pending = checks.filter((check) => check.status !== 'done');
  return [`\n  ${chalk.bold(name)}  ${healthBar(percent, 10)} ${chalk.gray(`${done}/${total}`)}`, ...pending.map(checkLine)];
}

/** Primero lo que existe y está roto; después, lo que aún no existe. */
function nextStep(goals: GoalProgress[]): string | undefined {
  const checks = goals.flatMap((goal) => goal.checks);
  const next = checks.find((check) => check.status === 'broken') ?? checks.find((check) => check.status === 'missing');
  return next && [nameOf(next), next.reason && format(next.reason.code, next.reason.params)].filter(Boolean).join(' · ');
}

export function printProgress({ percent, done, total, goals }: ProgressReport): void {
  const next = nextStep(goals);
  console.log([
    `\n${chalk.bold(t('progress.title'))}\n`,
    `  ${healthBar(percent, 30)}`,
    chalk.gray(t('progress.total', { p0: done, p1: total })),
    ...goals.flatMap(goalLines),
    ...(next ? [`\n${chalk.bold(t('progress.next', { p0: next }))}`] : []),
    `\n${chalk.gray(t('progress.scope'))}\n`,
  ].join('\n'));
}
