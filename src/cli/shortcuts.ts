import chalk from 'chalk';
import { Command } from 'commander';
import * as fs from 'fs';
import { t } from '../shared/i18n';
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
    .action((acceptPath: string, opts: ScanOptions) => {
      scanOrWatch(acceptPath, { ...opts, updateBaseline: true, baseline: true });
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

export function registerCi(program: Command): void {
  withProjectOptions(program.command('ci').description(t('cli.ciCommand')).argument('[path]', t('cli.path'), '.'))
    .option('--max-warnings <n>', t('cli.maxWarnings'))
    .option('--format <format>', t('cli.format'))
    .option('--html [file]', t('cli.html'))
    .action((ciPath: string, opts: ScanOptions) => {
      scanOrWatch(ciPath, { ...opts, ci: true, baseline: true });
    });
}
