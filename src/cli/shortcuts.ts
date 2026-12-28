import chalk from 'chalk';
import { Command } from 'commander';
import * as fs from 'fs';
import { problemsIn } from '../api';
import { Violation } from '../domain/types';
import { t } from '../shared/i18n';
import { acceptOnly } from './accept';
import { offerToSave } from './proposal';
import { ScanOptions, scanOrWatch, withProjectOptions, withScanOptions } from './scan-command';
import { unknownCommand } from './suggestions';

const commandNames = (program: Command): string[] => program.commands.map((command) => command.name()).filter((name) => name !== DEFAULT_COMMAND);

/** Nombre interno: se ejecuta al escribir `autopsia` a secas y no aparece en la ayuda. */
const DEFAULT_COMMAND = 'check';

const isWord = (text: string): boolean => /^[\w-]+$/.test(text);

/** `autopsia [carpeta]`: revisa el proyecto aunque todavía no tenga configuración. */
export function registerDefault(program: Command): void {
  withScanOptions(program.command(DEFAULT_COMMAND, { isDefault: true, hidden: true }).argument('[path]', t('cli.path'), '.'))
    .description(t('cli.scan'))
    .action(async (scanPath: string, opts: ScanOptions) => {
      if (isWord(scanPath) && !fs.existsSync(scanPath)) {
        console.error(chalk.red(unknownCommand(scanPath, commandNames(program))));
        process.exitCode = 2;
        return;
      }
      const { outcome } = scanOrWatch(scanPath, { ...opts, detect: true });
      if (outcome && !opts.watch) await offerToSave(outcome);
    });
}

export function registerView(program: Command): void {
  withProjectOptions(program.command('view').description(t('cli.view')).argument('[path]', t('cli.path'), '.'))
    .option('--html [file]', t('cli.html'))
    .option('-w, --watch', t('cli.watch'))
    .addHelpText('after', t('cli.viewExamples'))
    .action((viewPath: string, opts: ScanOptions) => {
      scanOrWatch(viewPath, { ...opts, html: opts.html ?? true, open: true, detect: true, baseline: true });
    });
}

export function registerWatch(program: Command): void {
  withProjectOptions(program.command('watch').description(t('cli.watchCommand')).argument('[path]', t('cli.path'), '.'))
    .option('--html [file]', t('cli.html'))
    .action((watchPath: string, opts: ScanOptions) => {
      scanOrWatch(watchPath, { ...opts, watch: true, detect: true, baseline: true });
    });
}

export function registerAccept(program: Command): void {
  withProjectOptions(program.command('accept').description(t('cli.accept')).argument('[path]', t('cli.path'), '.'))
    .option('--only <place>', t('cli.acceptOnly'))
    .action((acceptPath: string, { only, ...opts }: ScanOptions & { only?: string }) => {
      if (only) process.exitCode = acceptOnly(acceptPath, only, opts);
      else scanOrWatch(acceptPath, { ...opts, updateBaseline: true, baseline: true });
    });
}

export function registerCompare(program: Command): void {
  withProjectOptions(program.command('compare').description(t('cli.compareCommand'))
    .argument('<before>', t('cli.compareBefore'))
    .argument('[path]', t('cli.path'), '.'))
    .action((before: string, comparePath: string, opts: ScanOptions) => {
      scanOrWatch(comparePath, { ...opts, compare: before, baseline: true });
    });
}

/** En un pull request, lo que la rama de destino ya tenía no es culpa de quien lo abre. */
function knownIn(root: string, { base = process.env.GITHUB_BASE_REF, config, format }: ScanOptions & { base?: string }): Violation[] | undefined {
  if (!base) return undefined;
  const known = problemsIn(root, base.replace(/^origin\//, ''), config);
  // Con --format json, la salida normal es solo para el reporte.
  if (format !== 'json' && format !== 'sarif') console.error(chalk.gray(t(known ? 'ci.onlyNew' : 'ci.noBase', { p0: base })));
  return known;
}

export function registerCi(program: Command): void {
  withProjectOptions(program.command('ci').description(t('cli.ciCommand')).argument('[path]', t('cli.path'), '.'))
    .option('--max-warnings <n>', t('cli.maxWarnings'))
    .option('--format <format>', t('cli.format'))
    .option('--html [file]', t('cli.html'))
    .option('--base <branch>', t('cli.ciBase'))
    .action((ciPath: string, opts: ScanOptions & { base?: string }) => {
      scanOrWatch(ciPath, { ...opts, ci: true, baseline: true, known: knownIn(ciPath, opts) });
    });
}
