import chalk from 'chalk';
import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { diagnose, initProject, loadTsconfigIssues, measureConfigCoverage, setupCi, verifyProject } from '../api';
import { INIT_PRESETS } from '../application/init';
import { GITHUB_WORKFLOW_TEMPLATE, WORKFLOW_FILE } from '../application/setup-ci';
import { printDoctor } from '../presentation/doctor-report';
import { printInit } from '../presentation/init-report';
import { printVerify } from '../presentation/verify-report';
import { t } from '../shared/i18n';
import { writeJson } from './output';

interface WriteOptions {
  force?: boolean;
  dryRun?: boolean;
}

interface CheckOptions {
  config: string;
  tsconfig?: string;
  output?: string;
}

const DOCTOR_EXIT_CODES = { ready: 0, incomplete: 1, error: 2 };

/** process.exit cortaría la salida que aún no terminó de escribirse en un pipe. */
function finish(exitCode: number): void {
  process.exitCode = exitCode;
}

/** Muestra el error y devuelve el código de salida de "argumentos incorrectos". */
function reject(message: string): number {
  console.error(message);
  return 2;
}

function runSetupCi(root: string, opts: WriteOptions): number {
  const { status, file } = setupCi(root, opts);
  if (status === 'preview') {
    console.log(chalk.bold(`\n--- ${WORKFLOW_FILE} (Dry Run) ---`));
    console.log(GITHUB_WORKFLOW_TEMPLATE);
    return 0;
  }
  if (status === 'exists') {
    console.error(chalk.yellow(t('setupCi.exists', { p0: file })));
    return 1;
  }
  console.log(chalk.green(t('setupCi.created', { p0: file })));
  console.log(`${chalk.gray(t('setupCi.hint'))}\n`);
  return 0;
}

function runInit(root: string, opts: WriteOptions & { preset?: string }): number {
  if (!fs.existsSync(root)) return reject(chalk.red(t('cli.missingPath', { p0: root })));
  const preset = INIT_PRESETS.find((name) => name === opts.preset);
  if (opts.preset !== undefined && !preset) return reject(t('init.invalidPreset'));

  console.log(chalk.gray(t('init.inspect', { p0: root })));
  const { status, configPath, config, hasNoLayers } = initProject(root, opts.force, { preset, dryRun: opts.dryRun });
  if (!config) {
    console.error(chalk.red(t('init.exists', { p0: configPath })));
    console.error(chalk.gray(t('init.forceHint')));
    return 1;
  }
  const isDryRun = status === 'preview';
  printInit({
    root,
    configPath,
    config,
    hasNoLayers: hasNoLayers === true,
    isDryRun,
    hasPrevious: isDryRun && fs.existsSync(configPath),
    showsPolicy: isDryRun || preset !== undefined,
    tsconfigIssues: loadTsconfigIssues(root),
    coverage: measureConfigCoverage(root, config),
  });
  return 0;
}

async function runVerify(root: string, { config, tsconfig, output, timeout }: CheckOptions & { timeout: string }): Promise<number> {
  const timeoutSeconds = Number(timeout);
  if (!fs.existsSync(root)) return reject(chalk.red(t('cli.missingPath', { p0: root })));
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0) return reject(chalk.red(t('cli.invalidTimeout')));
  console.log(chalk.gray(t('verify.running', { p0: root })));
  const report = await verifyProject(root, { config, tsconfig, timeoutSeconds });
  printVerify(report);
  if (output) writeJson(output, report);
  return report.verdict === 'passed' ? 0 : 1;
}

function runDoctor(root: string, { config, tsconfig, output }: CheckOptions): number {
  if (!fs.existsSync(root)) return reject(chalk.red(t('cli.missingPath', { p0: root })));
  const report = diagnose(root, config, tsconfig);
  printDoctor(report);
  if (output) writeJson(output, report);
  return DOCTOR_EXIT_CODES[report.status];
}

export function registerSetupCi(program: Command): void {
  program
    .command('setup-ci')
    .description(t('cli.setupCi'))
    .argument('[path]', t('cli.path'), '.')
    .option('--force', t('cli.force'))
    .option('--dry-run', t('init.dryRun'))
    .action((target: string, opts: WriteOptions) => finish(runSetupCi(path.resolve(target), opts)));
}

export function registerInit(program: Command): void {
  program
    .command('init')
    .description(t('cli.init'))
    .argument('[path]', t('cli.initPath'), '.')
    .option('--force', t('cli.force'))
    .option('--preset <preset>', t('init.preset'))
    .option('--dry-run', t('init.dryRun'))
    .action((target: string, opts: WriteOptions & { preset?: string }) => finish(runInit(path.resolve(target), opts)));
}

export function registerVerify(program: Command): void {
  program
    .command('verify')
    .description(t('cli.verify'))
    .argument('[path]', t('cli.path'), '.')
    .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
    .option('--tsconfig <file>', t('cli.tsconfig'))
    .option('-o, --output <file>', t('cli.output'))
    .option('--timeout <seconds>', t('cli.verifyTimeout'), '600')
    .action(async (target: string, opts: CheckOptions & { timeout: string }) => finish(await runVerify(path.resolve(target), opts)));
}

export function registerDoctor(program: Command): void {
  program
    .command('doctor')
    .description(t('doctor.description'))
    .argument('[path]', t('cli.path'), '.')
    .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
    .option('--tsconfig <file>', t('cli.tsconfig'))
    .option('-o, --output <file>', t('cli.output'))
    .action((target: string, opts: CheckOptions) => finish(runDoctor(path.resolve(target), opts)));
}
