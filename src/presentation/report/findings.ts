import chalk from 'chalk';
import { FindingGroup, groupFindings, publishingFindings, Weight } from '../../domain/verdict';
import { ScanResult } from '../../domain/types';
import { MessageKey, present, t, titleOf } from '../../shared/i18n';
import { locationOf, Paint } from './style';
import { acceptedOf, sharedAdvice } from './summary';

const SECTIONS: [weight: Weight, title: MessageKey, paint: Paint][] = [
  ['blocks', 'section.blocks', chalk.red.bold], ['review', 'section.review', chalk.yellow.bold], ['later', 'section.later', chalk.bold],
];

/** Todos los sitios de un problema. La regla va al lado: hace falta para configurarla o ignorarla. */
function groupLines({ code, rule, violations }: FindingGroup): string[] {
  const advice = sharedAdvice(violations);
  return [
    `  ${chalk.bold(titleOf(code, rule))} ${chalk.gray(`(${violations.length}) ${rule}`)}`,
    ...(advice ? [chalk.gray(`    ${advice}`)] : []),
    ...violations.flatMap((violation) => {
      const { message, detail } = present(violation);
      return [`    ${chalk.cyan(locationOf(violation))}  ${message}`, ...(detail && !advice ? [chalk.gray(`      ${detail}`)] : [])];
    }),
    '',
  ];
}

const countOf = (groups: FindingGroup[]): number => groups.reduce((total, { violations }) => total + violations.length, 0);
const section = (title: string, groups: FindingGroup[]): string[] =>
  groups.length === 0 ? [] : [`  ${title} ${chalk.gray(`(${countOf(groups)})`)}`, '', ...groups.flatMap(groupLines)];

/** Cada hallazgo, en el mismo orden que la app. */
export function findingsSection(result: ScanResult): string[] {
  const { suppressedCount } = result;
  const groups = groupFindings(publishingFindings(result));
  return [
    ...SECTIONS.flatMap(([weight, title, paint]) => section(paint(t(title)), groups.filter((group) => group.weight === weight))),
    ...section(chalk.gray(t('section.accepted')), groupFindings(acceptedOf(result))),
    ...(suppressedCount ? [chalk.gray(t('report.suppressed', { p0: suppressedCount })), ''] : []),
  ];
}

export function strengthsSection({ strengths = [] }: ScanResult): string[] {
  if (strengths.length === 0) return [];
  return [chalk.bold(`  ${t('section.strengths')}`), ...strengths.map(({ code, params }) => `    ${chalk.green('✔')} ${t(code, params)}`), ''];
}
