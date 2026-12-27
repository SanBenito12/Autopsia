import chalk from 'chalk';
import { InitCoverage } from '../application/init';
import { AnalysisIssue, AutopsiaConfig } from '../domain/types';
import { present, t } from '../shared/i18n';

/** Por debajo, el config generado deja demasiado sin clasificar. */
const GOOD_COVERAGE = 80;

export interface InitSummary {
  root: string;
  configPath: string;
  config: AutopsiaConfig;
  isExample: boolean;
  isDryRun: boolean;
  /** Ya había una configuración, que --dry-run no toca. */
  hasPrevious: boolean;
  /** El usuario pidió ver la política completa (preset o --dry-run). */
  showsPolicy: boolean;
  tsconfigIssues: AnalysisIssue[];
  coverage: InitCoverage;
}

const isLow = ({ totalFiles, percent }: InitCoverage): boolean => totalFiles > 0 && percent < GOOD_COVERAGE;

function previewLines({ isDryRun, hasPrevious, showsPolicy, config }: InitSummary): string[] {
  return [
    ...(isDryRun ? [t('init.preview')] : []),
    ...(isDryRun && hasPrevious ? [t('init.existingPreview')] : []),
    ...(showsPolicy ? [t('init.policy'), JSON.stringify(config, null, 2)] : []),
  ];
}

function layerLines({ isExample, config, coverage }: InitSummary): string[] {
  if (isExample) {
    return [chalk.yellow(t('init.noLayers')), ...[t('init.example'), t('init.patterns'), t('init.allowed'), t('init.modules')].map((line) => chalk.gray(line))];
  }
  const rows = config.layers.map(({ name, patterns = [], files = [] }) => `    ${name.padEnd(16)} ${chalk.gray([...patterns, ...files].join(', '))}`);
  return [isLow(coverage) ? chalk.yellow(t('init.partial')) : chalk.green(t('init.detected')), ...rows];
}

function coverageLines({ coverage }: InitSummary): string[] {
  const { totalFiles, classifiedFiles, percent, unclassifiedExamples } = coverage;
  const summary = t('init.coverage', { p0: classifiedFiles, p1: totalFiles, p2: percent });
  const verdict = isLow(coverage)
    ? [chalk.yellow(t('init.low', { p0: summary })), chalk.gray(t('init.adjust'))]
    : [chalk.green(t('init.initial', { p0: summary }))];
  return [
    ...(totalFiles > 0 ? verdict : []),
    ...unclassifiedExamples.map((file) => chalk.gray(t('init.unclassified', { p0: file }))),
  ];
}

export function printInit(summary: InitSummary): void {
  console.log([
    ...previewLines(summary),
    ...summary.tsconfigIssues.flatMap((issue) => [present(issue).message, issue.detail ?? '', t('doctor.tsconfigFix')]),
    ...layerLines(summary),
    ...coverageLines(summary),
    ...(summary.isDryRun ? [] : [chalk.bold(t('init.saved', { p0: summary.configPath }))]),
    ...[t('init.rules'), t('init.levels'), t('init.try', { p0: summary.root })].map((line) => chalk.gray(line)),
    '',
  ].join('\n'));
}
