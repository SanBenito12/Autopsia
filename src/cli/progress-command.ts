import chalk from 'chalk';
import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { checkProgress, initPlan, startWatcher, verifyProject } from '../api';
import { ScanProjectOptions } from '../application/scan';
import { printProgress } from '../presentation/progress-report';
import { printReady } from '../presentation/verify-report';
import { t } from '../shared/i18n';
import { quoted, RUN } from '../shared/i18n/command';
import { writeJson } from './output';
import { withProjectOptions } from './scan-command';

interface ProgressOptions {
  config: string;
  tsconfig?: string;
  output?: string;
  init?: boolean;
  watch?: boolean;
  min?: string;
}

function reject(message: string): number {
  console.error(chalk.red(message));
  return 2;
}

const scanOptions = ({ config, tsconfig }: Pick<ProgressOptions, 'config' | 'tsconfig'>): ScanProjectOptions => ({ config, tsconfig });

function createPlan(root: string, opts: ProgressOptions): number {
  const result = initPlan(root, scanOptions(opts));
  if (result.status === 'error') return reject(result.error.message.trim());
  if (result.status === 'exists') {
    console.error(chalk.yellow(t('progress.exists', { p0: result.file })));
    return 1;
  }
  console.log(chalk.green(t('progress.created', { p0: result.file })));
  console.log(`${chalk.gray(t('progress.createdHint'))}\n`);
  return 0;
}

function measure(root: string, opts: ProgressOptions): number {
  const outcome = checkProgress(root, scanOptions(opts));
  if (!outcome.ok && outcome.reason === 'scan') return reject(outcome.error.message.trim());
  if (!outcome.ok) {
    console.error(chalk.yellow(t('progress.noPlan', { p0: RUN })));
    console.error(chalk.gray(t('progress.noPlanHint')));
    return 2;
  }
  printProgress(outcome.report);
  if (opts.output) writeJson(opts.output, outcome.report);
  return opts.min !== undefined && outcome.report.percent < Number(opts.min) ? 1 : 0;
}

function runProgress(root: string, opts: ProgressOptions): number {
  if (!fs.existsSync(root)) return reject(t('cli.missingPath', { p0: root }));
  const min = Number(opts.min ?? 1);
  if (!Number.isInteger(min) || min < 1 || min > 100) return reject(t('progress.invalidMin'));
  if (opts.init) return createPlan(root, opts);
  const exitCode = measure(root, opts);
  if (opts.watch) startWatcher({ root, ignoredFiles: opts.output ? [opts.output] : [], onChange: () => { measure(root, opts); } });
  return opts.watch ? 0 : exitCode;
}

export function registerProgress(program: Command): void {
  withProjectOptions(program.command('progress').description(t('cli.progress')).argument('[path]', t('cli.path'), '.'))
    .option('--init', t('cli.progressInit'))
    .option('-w, --watch', t('cli.progressWatch'))
    .option('--min <percent>', t('cli.progressMin'))
    .action((target: string, opts: ProgressOptions) => { process.exitCode = runProgress(path.resolve(target), opts); });
}

async function runReady(root: string, { config, tsconfig, output, timeout }: ProgressOptions & { timeout: string }): Promise<number> {
  const timeoutSeconds = Number(timeout);
  if (!fs.existsSync(root)) return reject(t('cli.missingPath', { p0: root }));
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0) return reject(t('cli.invalidTimeout'));
  console.log(chalk.gray(t('verify.running', { p0: root })));
  const report = await verifyProject(root, { config, tsconfig, timeoutSeconds, release: true });
  printReady(report, root === process.cwd() ? '' : ` ${quoted(root)}`);
  if (output) writeJson(output, report);
  // Un posible fallo sin mirar no hace fallar ningún paso, pero tampoco permite decir «Listo»
  return report.judgement?.state === 'ready' ? 0 : 1;
}

export function registerReady(program: Command): void {
  withProjectOptions(program.command('ready').description(t('cli.ready')).argument('[path]', t('cli.path'), '.'))
    .option('--timeout <seconds>', t('cli.readyTimeout'), '1800')
    .action(async (target: string, opts: ProgressOptions & { timeout: string }) => { process.exitCode = await runReady(path.resolve(target), opts); });
}
