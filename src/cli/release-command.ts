import chalk from 'chalk';
import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { checkRelease } from '../api';
import { ReleaseState } from '../domain/release';
import { printRelease } from '../presentation/release-report';
import { t } from '../shared/i18n';
import { writeJson } from './output';

interface ReleaseCommandOptions {
  from?: string;
  to?: string;
  config: string;
  output?: string;
}

const EXIT_CODES: Record<ReleaseState, number> = { nothing: 0, clear: 0, behind: 1, conflicts: 1, problems: 1 };

function runRelease(root: string, { output, ...options }: ReleaseCommandOptions): number {
  if (!fs.existsSync(root)) {
    console.error(chalk.red(t('cli.missingPath', { p0: root })));
    return 2;
  }
  console.log(chalk.gray(t('release.running')));
  const outcome = checkRelease(root, options);
  if (!outcome.ok) {
    console.error(chalk.red(outcome.error));
    if (outcome.branches.length > 0) console.error(chalk.gray(outcome.branches.map((name) => `  ${name}`).join('\n')));
    return 2;
  }
  printRelease(outcome.report);
  if (output) writeJson(output, outcome.report);
  return EXIT_CODES[outcome.report.state];
}

export function registerRelease(program: Command): void {
  program
    .command('release')
    .description(t('cli.release'))
    .argument('[path]', t('cli.path'), '.')
    .option('--from <branch>', t('cli.releaseFrom'))
    .option('--to <branch>', t('cli.releaseTo'))
    .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
    .option('-o, --output <file>', t('cli.output'))
    .action((target: string, opts: ReleaseCommandOptions) => { process.exitCode = runRelease(path.resolve(target), opts); });
}
