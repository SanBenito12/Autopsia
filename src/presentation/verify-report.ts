import chalk from 'chalk';
import { StepStatus, VerifyReport, VerifyStep } from '../application/verify';
import { t } from '../shared/i18n';
import { boldFor } from './report/style';

const ICONS: Record<StepStatus, string> = {
  passed: chalk.green('✔'), failed: chalk.red('✖'), missing: chalk.yellow('⚠'), 'not-applicable': chalk.gray('–'),
};

function stepLines({ id, status, detail, output }: VerifyStep): string[] {
  const summary = `  ${ICONS[status]} ${t(`verify.step.${id}`).padEnd(24)} ${chalk.gray(detail)}`;
  return output ? [summary, chalk.gray(output.replace(/^/gm, '      '))] : [summary];
}

export function printVerify({ steps, verdict }: VerifyReport): void {
  console.log([
    `\n${chalk.bold(t('verify.title'))}\n`,
    ...steps.flatMap(stepLines),
    `\n  ${boldFor(verdict === 'passed', verdict === 'failed')(t(`verify.${verdict}`))}`,
    `${chalk.gray(t('verify.scope'))}\n`,
  ].join('\n'));
}
