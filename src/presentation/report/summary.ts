import chalk from 'chalk';
import { blindSpotsOf, FindingGroup, judge, Proof, publishingFindings, Todo, todosOf, Verdict, VerdictState } from '../../domain/verdict';
import { AnalysisIssue, ScanResult, Violation } from '../../domain/types';
import { MessageKey, present, t, titleOf } from '../../shared/i18n';
import { RUN } from '../../shared/i18n/command';
import { checkName, Judged, reasonText, sourceText, stackText } from '../verdict-text';
import { locationOf, Paint } from './style';

/** Más que esto de una vez no ayuda a decidir por dónde empezar. */
const LISTED = 3;
const PAINT: Record<VerdictState, Paint> = { ready: chalk.green.bold, 'not-ready': chalk.red.bold, review: chalk.yellow.bold, unchecked: chalk.yellow.bold };

/** El veredicto, su razón y de qué proyecto se habla. */
export function headline(judged: Judged): string[] {
  const { state } = judged.verdict;
  const about = [stackText(judged), sourceText(judged)].filter(Boolean);
  return ['', `  ${PAINT[state](t(`verdict.${state}`).toUpperCase())}`, `  ${reasonText(judged)}`, ...about.map((line) => chalk.gray(`  ${line}`)), ''];
}

const more = (total: number): string[] => total > LISTED ? [chalk.gray(`      ${t('todo.more', { p0: total - LISTED })}`)] : [];

/** El consejo, si es el mismo en todos los sitios. */
export function sharedAdvice(violations: Violation[]): string | undefined {
  const [first, ...others] = violations.map((violation) => present(violation).detail);
  return others.every((detail) => detail === first) ? first : undefined;
}

function findingLines({ code, weight, violations }: FindingGroup): string[] {
  const icon = weight === 'blocks' ? chalk.red('✖') : chalk.yellow('!');
  const [only] = violations;
  const title = violations.length === 1 ? present(only).message : `${titleOf(code, only.rule)} ${chalk.gray(`(${violations.length})`)}`;
  const advice = sharedAdvice(violations);
  return [
    `  ${icon} ${chalk.bold(title)}`,
    ...violations.slice(0, LISTED).map((violation) => chalk.cyan(`      ${locationOf(violation)}`)),
    ...more(violations.length),
    ...(advice ? [chalk.gray(`      ${advice}`)] : []),
    '',
  ];
}

const isFailed = ({ status }: Proof): boolean => status === 'failed';

/** El motivo ya está en la lista de comprobaciones: aquí solo se dice qué toca arreglar. */
const checkLines = (check: Proof): string[] =>
  [`  ${isFailed(check) ? chalk.red('✖') : chalk.yellow('!')} ${chalk.bold(t(isFailed(check) ? 'todo.failed' : 'todo.missing', { p0: checkName(check.id).toLowerCase() }))}`, ''];

const lines = (todo: Todo): string[] => todo.kind === 'findings' ? findingLines(todo.group) : checkLines(todo.check);

function blindLines(issues: AnalysisIssue[]): string[] {
  if (issues.length === 0) return [];
  return [
    `  ${chalk.yellow('!')} ${chalk.bold(t('todo.blind'))} ${chalk.gray(`(${issues.length})`)}`,
    ...issues.slice(0, LISTED).map((issue) => `      ${issue.file ? `${chalk.cyan(locationOf(issue))} ` : ''}${present(issue).message}`),
    ...more(issues.length),
    '',
  ];
}

/** Mirar un aviso y decir que está bien tiene que ser igual de fácil que arreglarlo. */
function acceptLines(groups: FindingGroup[], place: string): string[] {
  const group = groups.find(({ weight }) => weight === 'review');
  return group ? [`  ${t('todo.accept')} ${chalk.cyan(`${RUN} accept${place} --only ${locationOf(group.violations[0])}`)}`] : [];
}

/** Hasta tres cosas que arreglar primero; de lo que puede esperar, solo cuánto hay. */
export function todoSection({ verdict, blindSpots }: Judged, { checks = [], place = '' }: { checks?: Proof[]; place?: string } = {}): string[] {
  const todos = todosOf(verdict.groups, checks);
  const items = [...todos.slice(0, LISTED).flatMap(lines), ...blindLines(blindSpots)];
  const { later } = verdict.counts;
  return [
    ...(items.length > 0 ? [chalk.bold(`  ${t('todo.title')}`), '', ...items] : []),
    ...(todos.length > LISTED ? [`  ${t('todo.more', { p0: todos.length - LISTED })}`] : []),
    ...(later > 0 ? [chalk.gray(`  ${later === 1 ? t('todo.laterOne') : t('todo.later', { p0: later })}`)] : []),
    ...acceptLines(verdict.groups, place),
    ...(todos.length > LISTED || later > 0 || verdict.counts.review > 0 ? [''] : []),
  ];
}

/** Qué escribir después. Con algo que impide publicar, lo primero es verlo entero. */
export function nextSection({ counts }: Verdict, place: string): string[] {
  const hasFindings = counts.blocks + counts.review + counts.later > 0;
  const commands: [label: MessageKey, command: string][] = [
    ...(counts.blocks === 0 ? [['todo.runReady', `${RUN} ready${place}`] as [MessageKey, string]] : []),
    ...(hasFindings ? [['todo.runAll', `${RUN}${place} --all`] as [MessageKey, string]] : []),
    ['todo.runView', `${RUN} view${place}`],
  ];
  const width = Math.max(...commands.map(([label]) => t(label).length)) + 3;
  return [chalk.bold(`  ${t('todo.next')}`), ...commands.map(([label, command]) => `    ${t(label).padEnd(width)}${chalk.cyan(command)}`), ''];
}

/** Sin ejecutar nada: solo se puede hablar del código. */
export const quickJudgement = (result: ScanResult): Judged =>
  ({ verdict: judge(result), source: result.source, technologies: result.technologies, blindSpots: blindSpotsOf(result), isComplete: false });

/** Los que ya se aceptaron y de verdad no cuentan al publicar. */
export function acceptedOf(result: ScanResult): Violation[] {
  const counted = new Set(publishingFindings(result));
  return (result.tolerated ?? []).filter((violation) => !counted.has(violation));
}
