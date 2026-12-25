#!/usr/bin/env node
import { t, setLocale, present } from "./i18n";
import { Command, CommanderError } from 'commander';
import chalk from 'chalk';
import * as fs from 'fs';
import * as path from 'path';
import { ScanResult } from './types';
import { printBaselineSaved, saveBaseline } from './baseline';
import { printReport, writeJson, printGitHubAnnotations, writeGitHubSummary } from './reporter';
import { openInBrowser, writeHtml } from './viewer';
import { INIT_PRESETS, runInit } from './init';
import { compareReports, loadReport, printComparison } from './compare';
import { diagnose, printDoctor } from './doctor';
import { scanProject } from './scan';
import { setupCi } from './setup-ci';
import { startWatcher } from './watcher';
import { printVerify, verifyProject } from './verify';

// Resolve presentation before building help. Commander remains responsible for parsing.
const languageArgs = process.argv.slice(2);
let requestedLanguage = 'en';
for (let i = 0; i < languageArgs.length && languageArgs[i] !== '--'; i++) {
  if (languageArgs[i] === '--lang') requestedLanguage = languageArgs[++i] ?? '';
  else if (languageArgs[i].startsWith('--lang=')) requestedLanguage = languageArgs[i].slice(7);
}
if (requestedLanguage === 'es') setLocale('es');
const program = new Command();
program
  .exitOverride()
  .configureOutput({ outputError: () => {} })
  .helpOption('-h, --help', t('cli.help'))
  .addHelpCommand('help [command]', t('cli.help'))
  .configureHelp({
    showGlobalOptions: true,
    formatHelp(command, helper) {
      const lines = [t('cli.usage') + ': ' + helper.commandUsage(command), '', command.description(), ''];
      const section = (title: string, entries: string[]) => {
        if (entries.length) lines.push(title + ':', ...entries, '');
      };
      section(t('cli.arguments'), helper.visibleArguments(command).map(a => '  ' + a.name() + '  ' + a.description));
      const options = [...helper.visibleOptions(command), ...helper.visibleGlobalOptions(command)];
      section(t('cli.options'), options.map(o => '  ' + o.flags + '  ' + o.description));
      section(t('cli.commands'), helper.visibleCommands(command).map(c => '  ' + helper.subcommandTerm(c) + '  ' + c.description()));
      return lines.join('\n');
    },
  });

program
  .name('autopsia')
  .option('--lang <language>', t('cli.lang'), 'en')
  .description(t("cli.description", {}))
  .version(require('../package.json').version, '-V, --version', t('cli.version'))
  .addHelpText(
    'after',
    t("cli.examples")
  );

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
}

const FORMATS = ['cli', 'github', 'json'];

/** Mensaje de error si las opciones de scan no son válidas. */
function invalidScanOption(opts: ScanOptions): string | undefined {
  if (opts.format !== undefined && !FORMATS.includes(opts.format)) return t('cli.invalidFormat');
  if (opts.maxWarnings !== undefined && !/^\d+$/.test(opts.maxWarnings)) return t('cli.invalidMaxWarnings');
  return undefined;
}

function writeStdout(text: string): void {
  const buffer = Buffer.from(text);
  for (let offset = 0; offset < buffer.length;) {
    try {
      offset += fs.writeSync(process.stdout.fd, buffer, offset);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
    }
  }
}

export function executeScan(scanPath: string, opts: ScanOptions): { exitCode: number; result?: ScanResult } {
  const invalidOption = invalidScanOption(opts);
  if (invalidOption) {
    console.error(chalk.red(invalidOption));
    return { exitCode: 2 };
  }
  // Con --format json, stdout lleva solo el reporte para poder encadenarlo.
  const isJson = opts.format === 'json';
  let previous: ScanResult | undefined;
  if (opts.compare) {
    try {
      previous = loadReport(opts.compare);
    } catch (error) {
      console.error(chalk.red(t('cli.compareError', { p0: error instanceof Error ? error.message : String(error) })));
      return { exitCode: 2 };
    }
  }

  const outcome = scanProject(scanPath, {
    config: opts.config,
    tsconfig: opts.tsconfig,
    baseline: opts.baseline,
    onScanStart: isJson ? undefined : (root) => console.log(chalk.gray(t('cli.scanning', { p0: root }))),
  });

  if (!outcome.ok) {
    const { error } = outcome;
    if (error.code === 'invalid-config') {
      console.error(chalk.red.bold(error.message));
      for (const issue of error.issues ?? []) console.error(chalk.red(`  - ${present(issue).message}`));
      console.error('');
    } else {
      console.error(chalk.red(error.message));
      if (error.code === 'missing-config') {
        console.error(chalk.gray(t('cli.initHint', {})));
        console.error(chalk.bold(`    npx autopsia-rn init ${scanPath}`));
        console.error(chalk.bold(`    npx autopsia-rn scan ${scanPath}`));
      }
    }
    return { exitCode: 2 };
  }

  const { result, config, allViolations } = outcome;
  const { root, violations, analysis } = result;

  if (opts.format !== 'github' && !isJson) {
    printReport(result);
  }
  if (previous) {
    result.comparison = compareReports(previous, result);
    if (!isJson) printComparison(result.comparison);
  }

  // Integración nativa con GitHub Actions y PRs
  if (opts.format === 'github' || (process.env.GITHUB_ACTIONS === 'true' && opts.ci && !isJson)) {
    printGitHubAnnotations(violations);
    writeGitHubSummary(result);
  }

  if (opts.updateBaseline) {
    const file = saveBaseline(root, allViolations);
    if (!isJson) printBaselineSaved(file, allViolations.length);
  }

  if (isJson) {
    if (opts.output) fs.writeFileSync(opts.output, JSON.stringify(result, null, 2), 'utf-8');
    // writeSync: process.exit no espera a que stdout termine de vaciarse en un pipe.
    writeStdout(JSON.stringify(result, null, 2) + '\n');
  } else if (opts.output) writeJson(result, opts.output);

  // --html sin valor (o --open solo) usa el nombre por defecto
  const htmlPath =
    typeof opts.html === 'string' ? opts.html : opts.html || opts.open ? 'autopsia-report.html' : null;
  if (htmlPath) {
    writeHtml(result, htmlPath);
    if (opts.open) openInBrowser(htmlPath);
  } else if (!opts.watch && !isJson) {
    console.log(chalk.gray(t('cli.graphHint', {})));
    console.log('');
  }

  const warnings = violations.filter((v) => v.severity === 'warning').length;
  const hasTooManyWarnings = opts.maxWarnings !== undefined && warnings > Number(opts.maxWarnings);
  if (opts.ci && hasTooManyWarnings) {
    console.error(chalk.red(t('cli.tooManyWarnings', { p0: warnings, p1: opts.maxWarnings! })));
  }

  const shouldFail =
    opts.ci &&
    (hasTooManyWarnings || violations.some((v) => v.severity === 'error') || (config.strict === true && analysis?.complete !== true));

  return { exitCode: shouldFail ? 1 : 0, result };
}

program
  .command('scan')
  .description(t("cli.scan", {}))
  .argument('[path]', t("cli.path", {}), '.')
  .option('-c, --config <file>', t("cli.config", {}), 'autopsia.config.json')
  .option('-o, --output <file>', t("cli.output", {}))
  .option('--tsconfig <file>', t("cli.tsconfig", {}))
  .option('--html [file]', t("cli.html", {}))
  .option('--open', t("cli.open", {}))
  .option('--ci', t("cli.ci", {}))
  .option('--max-warnings <n>', t('cli.maxWarnings'))
  .option('--compare <file>', t("cli.compare", {}))
  .option('--update-baseline', t("cli.baseline", {}))
  .option('--no-baseline', t("cli.noBaseline", {}))
  .option('-w, --watch', t("cli.watch"))
  .option('--format <format>', t("cli.format"))
  .addHelpText(
    'after',
    t("cli.scanExamples")
  )
  .action((scanPath: string, opts: ScanOptions) => {
    const { exitCode } = executeScan(scanPath, opts);
    if (!opts.watch) {
      if (exitCode !== 0) process.exit(exitCode);
      return;
    }
    const root = path.resolve(scanPath);
    console.log(chalk.blue(t("watcher.start", { p0: root })));
    startWatcher({
      root,
      onChange: (changed) => {
        console.log(chalk.yellow(t("watcher.changed", { p0: changed })));
        const res = executeScan(scanPath, { ...opts, open: false, ci: false });
        if (res.result && res.result.violations.length === 0) {
          console.log(chalk.green(t("watcher.clean", {})));
        }
      },
    });
  });

program
  .command('view')
  .description(t("cli.view"))
  .argument('[path]', t("cli.path"), '.')
  .option('-c, --config <file>', t("cli.config"), 'autopsia.config.json')
  .option('-o, --output <file>', t("cli.output"))
  .option('--tsconfig <file>', t("cli.tsconfig"))
  .option('--html [file]', t("cli.html"))
  .option('-w, --watch', t("cli.watch"))
  .addHelpText('after', t("cli.viewExamples"))
  .action((viewPath: string, opts: { config: string; output?: string; tsconfig?: string; html?: string | boolean; watch?: boolean }) => {
    const scanOpts: ScanOptions = {
      config: opts.config,
      output: opts.output,
      tsconfig: opts.tsconfig,
      html: opts.html ?? true,
      open: true,
      baseline: true,
      watch: opts.watch,
    };
    const { exitCode } = executeScan(viewPath, scanOpts);
    if (!opts.watch) {
      if (exitCode !== 0) process.exit(exitCode);
      return;
    }
    const root = path.resolve(viewPath);
    console.log(chalk.blue(t("watcher.start", { p0: root })));
    startWatcher({
      root,
      onChange: (changed) => {
        console.log(chalk.yellow(t("watcher.changed", { p0: changed })));
        const res = executeScan(viewPath, { ...scanOpts, open: false, ci: false });
        if (res.result && res.result.violations.length === 0) {
          console.log(chalk.green(t("watcher.clean", {})));
        }
      },
    });
  });

program
  .command('setup-ci')
  .description(t("cli.setupCi"))
  .argument('[path]', t("cli.path"), '.')
  .option('--force', t("cli.force"))
  .option('--dry-run', t("init.dryRun"))
  .action((ciPath: string, opts: { force?: boolean; dryRun?: boolean }) => {
    const root = path.resolve(ciPath);
    process.exit(setupCi(root, { force: opts.force, dryRun: opts.dryRun }));
  });

program
  .command('init')
  .description(t("cli.init", {}))
  .argument('[path]', t("cli.initPath", {}), '.')
  .option('--force', t("cli.force", {}))
  .option('--preset <preset>', t('init.preset'))
  .option('--dry-run', t('init.dryRun'))
  .action((initPath: string, opts: { force?: boolean; preset?: string; dryRun?: boolean }) => {
    const root = path.resolve(initPath);
    if (!fs.existsSync(root)) {
      console.error(chalk.red(t("cli.missingPath", {p0: root})));
      process.exit(2);
    }
    const preset = INIT_PRESETS.find((name) => name === opts.preset);
    if (opts.preset !== undefined && !preset) {
      console.error(t('init.invalidPreset')); process.exit(2);
    }
    process.exit(runInit(root, opts.force ?? false, { preset, dryRun: opts.dryRun }));
  });

program
  .command('verify')
  .description(t('cli.verify'))
  .argument('[path]', t('cli.path'), '.')
  .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
  .option('--tsconfig <file>', t('cli.tsconfig'))
  .option('-o, --output <file>', t('cli.output'))
  .option('--timeout <seconds>', t('cli.verifyTimeout'), '600')
  .action(async (verifyPath: string, opts: { config: string; tsconfig?: string; output?: string; timeout: string }) => {
    const root = path.resolve(verifyPath);
    const timeoutSeconds = Number(opts.timeout);
    if (!fs.existsSync(root) || !Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0) {
      console.error(chalk.red(fs.existsSync(root) ? t('cli.invalidTimeout') : t('cli.missingPath', { p0: root })));
      process.exit(2);
    }
    console.log(chalk.gray(t('verify.running', { p0: root })));
    const report = await verifyProject(root, { config: opts.config, tsconfig: opts.tsconfig, timeoutSeconds });
    printVerify(report);
    if (opts.output) fs.writeFileSync(opts.output, JSON.stringify(report, null, 2) + '\n');
    process.exit(report.verdict === 'passed' ? 0 : 1);
  });

program.command('doctor')
  .description(t('doctor.description'))
  .argument('[path]', t('cli.path'), '.')
  .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
  .option('--tsconfig <file>', t('cli.tsconfig'))
  .option('-o, --output <file>', t('cli.output'))
  .action((doctorPath: string, opts: { config: string; tsconfig?: string; output?: string }) => {
    const report = diagnose(path.resolve(doctorPath), opts.config, opts.tsconfig);
    printDoctor(report);
    if (opts.output) fs.writeFileSync(opts.output, JSON.stringify(report, null, 2) + '\n');
    process.exit(report.status === 'ready' ? 0 : report.status === 'incomplete' ? 1 : 2);
  });

if (!['en', 'es'].includes(requestedLanguage)) {
  console.error(t('cli.invalidLang'));
  program.outputHelp();
  process.exit(2);
}
function reportFailure(error: unknown): never {
  if (error instanceof CommanderError) {
    if (error.exitCode === 0) process.exit(0);
    console.error(t('cli.parseError'));
    program.outputHelp();
    process.exit(error.exitCode);
  }
  console.error(t('cli.failed', { p0: error instanceof Error ? error.message : String(error) }));
  process.exit(2);
}

program.parseAsync().catch(reportFailure);
