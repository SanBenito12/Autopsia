import chalk from 'chalk';
import { StepStatus, VerifyReport, VerifyStep } from '../application/verify';
import { isWorthShowing } from '../domain/verdict';
import { t } from '../shared/i18n';
import { boldFor } from './report/style';
import { headline, todoSection } from './report/summary';
import { checkName } from './verdict-text';

const ICONS: Record<StepStatus, string> = {
  passed: chalk.green('✔'), failed: chalk.red('✖'), missing: chalk.yellow('!'), 'not-applicable': chalk.gray('–'),
};

function stepLines({ id, status, detail, output, remedy }: VerifyStep): string[] {
  const summary = `  ${ICONS[status]} ${checkName(id).padEnd(16)} ${chalk.gray(detail)}`;
  // Lo que se puede arreglar aquí mismo va antes que los errores, que quizá se vayan con eso
  if (remedy) return [summary, `      ${t('verify.remedy', { p0: remedy.command.label })}`];
  return output ? [summary, chalk.gray(output.replace(/^/gm, '      '))] : [summary];
}

/** Lo rápido, sin compilar: pasar aquí no basta para decir «Listo». */
export function printVerify({ steps, verdict }: VerifyReport): void {
  console.log([
    `\n${chalk.bold(t('verify.title'))}\n`,
    ...steps.filter(isWorthShowing).flatMap(stepLines),
    `\n  ${boldFor(verdict === 'passed', verdict === 'failed')(t(`verify.${verdict}`))}`,
    `${chalk.gray(`  ${t('verdict.promise')}`)}\n`,
  ].join('\n'));
}

/** El veredicto completo: las mismas palabras y el mismo orden que la app. */
export function printReady({ steps, limits, judgement, source, technologies, unread = [] }: VerifyReport, place = ''): void {
  const judged = judgement && { verdict: judgement, source, technologies, blindSpots: unread, isComplete: true };
  console.log([
    ...(judged ? headline(judged) : ['']),
    ...steps.filter(isWorthShowing).flatMap(stepLines),
    '',
    ...(judged ? todoSection(judged, { checks: steps, place }) : []),
    ...(limits.length > 0 ? [chalk.bold(`  ${t('verdict.limits')}`), ...limits.map(({ code, params }) => `    ${t(code, params)}`), ''] : []),
    `${chalk.gray(`  ${t('verdict.promise')}`)}\n`,
  ].join('\n'));
}
