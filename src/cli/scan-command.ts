import chalk from 'chalk';
import { Command } from 'commander';
import * as path from 'path';
import { compareReports, createScanSession, loadReport, saveBaseline, scanProject, startWatcher } from '../api';
import { ScanError, ScanSuccess } from '../application/scan';
import { ScanResult, Violation } from '../domain/types';
import { printGitHubAnnotations } from '../presentation/github';
import { printComparison, printReport } from '../presentation/report';
import { sarifReport } from '../presentation/sarif';
import { present, t } from '../shared/i18n';
import { quoted, RUN } from '../shared/i18n/command';
import { openReport, VERSION, writeGitHubSummary, writeHtml, writeJson, writeStdout } from './output';
import { proposalNotice } from './proposal';

export interface ScanOptions {
  config: string;
  compare?: string;
  output?: string;
  tsconfig?: string;
  html?: string | boolean;
  open?: boolean;
  ci?: boolean;
  updateBaseline?: boolean;
  baseline: boolean;
  watch?: boolean;
  format?: string;
  maxWarnings?: string;
  /** Cada hallazgo, no solo lo primero */
  all?: boolean;
  /** Sin configuración, usar las capas detectadas en vez de fallar. */
  detect?: boolean;
  /** Problemas que ya estaban en la rama de destino. */
  known?: Violation[];
}

export interface ScanRun {
  exitCode: number;
  outcome?: ScanSuccess;
}

const FORMATS = ['cli', 'github', 'json', 'sarif'];
const DEFAULT_HTML = 'autopsia-report.html';

/** Mensaje de error si las opciones de scan no son válidas. */
function invalidOption({ format, maxWarnings }: ScanOptions): string | undefined {
  if (format !== undefined && !FORMATS.includes(format)) return t('cli.invalidFormat');
  if (maxWarnings !== undefined && !/^\d+$/.test(maxWarnings)) return t('cli.invalidMaxWarnings');
  return undefined;
}

/** Reporte con el que comparar; se lee antes de escanear para fallar pronto. */
function previousReport(file: string | undefined): { report?: ScanResult; error?: string } {
  if (!file) return {};
  try {
    return { report: loadReport(file) };
  } catch (error) {
    return { error: t('cli.compareError', { p0: error instanceof Error ? error.message : String(error) }) };
  }
}

/** La carpeta tal como se escribió, para que los comandos sugeridos se puedan copiar. */
const placeOf = (scanPath: string): string => scanPath === '.' ? '' : ` ${quoted(scanPath)}`;

export function printScanError({ code, message, issues = [] }: ScanError, scanPath: string): void {
  if (code === 'invalid-config') {
    const problems = issues.map((issue) => chalk.red(`  - ${present(issue).message}`));
    console.error([chalk.red.bold(message), ...problems, ''].join('\n'));
    return;
  }
  console.error(chalk.red(message));
  if (code !== 'missing-config') return;
  console.error(chalk.gray(t('cli.initHint')));
  console.error(chalk.bold(`    ${RUN}${placeOf(scanPath)}`));
}

function updateBaseline(root: string, violations: Violation[]): void {
  const file = saveBaseline(root, violations);
  console.log(chalk.green(t('baseline.saved', { p0: file })));
  console.log(`${chalk.gray(t('baseline.hint', { p0: violations.length }))}\n`);
}

/** --html sin valor (o --open solo) usa el nombre por defecto. */
function emitHtml(result: ScanResult, { html, open }: ScanOptions): void {
  if (!html && !open) return;
  const file = typeof html === 'string' ? html : DEFAULT_HTML;
  writeHtml(result, file);
  if (open) openReport(file);
}

/** Salida para personas: consola, GitHub Actions y archivos pedidos. */
/** En CI nadie puede pedir el resto después: se enseña todo. */
function emitReport({ result, allViolations }: ScanSuccess, opts: ScanOptions, place: string): void {
  if (opts.format !== 'github') printReport(result, { isFull: opts.all || opts.ci, place });
  if (result.comparison) printComparison(result.comparison);
  if (opts.format === 'github' || (process.env.GITHUB_ACTIONS === 'true' && opts.ci)) {
    printGitHubAnnotations(result.violations);
    writeGitHubSummary(result);
  }
  if (opts.updateBaseline) updateBaseline(result.root, allViolations);
  if (opts.output) {
    writeJson(opts.output, result);
    console.log(`${chalk.gray(t('report.json', { p0: opts.output }))}\n`);
  }
  emitHtml(result, opts);
}

/** Con --format json o sarif, stdout lleva solo el reporte para poder encadenarlo. */
function emitData({ result, allViolations }: ScanSuccess, opts: ScanOptions): void {
  if (opts.updateBaseline) saveBaseline(result.root, allViolations);
  if (opts.output) writeJson(opts.output, result);
  const report = opts.format === 'sarif' ? sarifReport(result, VERSION) : result;
  writeStdout(`${JSON.stringify(report, null, 2)}\n`);
  emitHtml(result, opts);
}

function failsCi({ result, config }: ScanSuccess, { ci, maxWarnings }: ScanOptions): boolean {
  if (!ci) return false;
  const warnings = result.violations.filter((v) => v.severity === 'warning').length;
  const hasTooManyWarnings = maxWarnings !== undefined && warnings > Number(maxWarnings);
  if (hasTooManyWarnings) console.error(chalk.red(t('cli.tooManyWarnings', { p0: warnings, p1: maxWarnings })));
  const isUnproven = config.strict === true && result.analysis?.complete !== true;
  return hasTooManyWarnings || isUnproven || warnings < result.violations.length;
}

const isData = ({ format }: ScanOptions): boolean => format === 'json' || format === 'sarif';

function executeScan(scanPath: string, opts: ScanOptions, scan = scanProject): ScanRun {
  const previous = previousReport(opts.compare);
  const error = invalidOption(opts) ?? previous.error;
  if (error) {
    console.error(chalk.red(error));
    return { exitCode: 2 };
  }

  const outcome = scan(scanPath, {
    config: opts.config,
    tsconfig: opts.tsconfig,
    baseline: opts.baseline,
    detect: opts.detect,
    known: opts.known,
    onScanStart: isData(opts) ? undefined : (root) => console.log(chalk.gray(t('cli.scanning', { p0: root }))),
  });
  if (!outcome.ok) {
    printScanError(outcome.error, scanPath);
    return { exitCode: 2 };
  }
  const { result } = outcome;
  if (previous.report) result.comparison = compareReports(previous.report, result);
  if (isData(opts)) emitData(outcome, opts);
  else emitReport(outcome, opts, placeOf(scanPath));
  if (outcome.proposal) console.error(proposalNotice(outcome));
  return { exitCode: failsCi(outcome, opts) ? 1 : 0, outcome };
}

/** Escanea una vez o, con --watch, en cada cambio. */
export function scanOrWatch(scanPath: string, opts: ScanOptions): ScanRun {
  if (!opts.watch) {
    const run = executeScan(scanPath, opts);
    process.exitCode = run.exitCode;
    return run;
  }
  const root = path.resolve(scanPath);
  const session = createScanSession();
  const ignoredFiles = opts.output ? [opts.output] : [];
  if (opts.updateBaseline) ignoredFiles.push(path.join(root, 'autopsia-baseline.json'));
  if (opts.html || opts.open) ignoredFiles.push(typeof opts.html === 'string' ? opts.html : DEFAULT_HTML);
  startWatcher({
    root,
    ignoredFiles,
    onChange: (changed, { full }) => {
      if (full) session.clear();
      console.log(chalk.yellow(t('watcher.changed', { p0: changed })));
      const { outcome } = executeScan(scanPath, { ...opts, open: false, ci: false }, session.scan);
      const result = outcome?.result;
      if (result?.analysis?.complete && result.violations.length === 0) console.log(chalk.green(t('watcher.clean')));
    },
  });
  const run = executeScan(scanPath, opts, session.scan);
  console.log(chalk.blue(t('watcher.start', { p0: root })));
  return run;
}

/** Opciones que comparten todos los comandos que escanean. */
export const withProjectOptions = (command: Command): Command => command
  .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
  .option('--tsconfig <file>', t('cli.tsconfig'))
  .option('-o, --output <file>', t('cli.output'));

export const withScanOptions = (command: Command): Command => withProjectOptions(command)
  .option('--all', t('cli.all'))
  .option('--html [file]', t('cli.html'))
  .option('--open', t('cli.open'))
  .option('--ci', t('cli.ci'))
  .option('--max-warnings <n>', t('cli.maxWarnings'))
  .option('--compare <file>', t('cli.compare'))
  .option('--update-baseline', t('cli.baseline'))
  .option('--no-baseline', t('cli.noBaseline'))
  .option('-w, --watch', t('cli.watch'))
  .option('--format <format>', t('cli.format'));

export function registerScan(program: Command): void {
  withScanOptions(program.command('scan').description(t('cli.scan')).argument('[path]', t('cli.path'), '.'))
    .addHelpText('after', t('cli.scanExamples'))
    .action((scanPath: string, opts: ScanOptions) => { scanOrWatch(scanPath, opts); });
}
