import chalk from 'chalk';
import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { checkTests, TestStrengthOptions, TestStrengthOutcome } from '../api';
import { printTestStrength } from '../presentation/test-strength-report';
import { t } from '../shared/i18n';
import { writeJson } from './output';

interface TestsOptions {
  config: string;
  all?: boolean;
  file: string[];
  max: string;
  min?: string;
  timeout: string;
  allowRemoteDb?: boolean;
  output?: string;
}

const isPositive = (text: string): boolean => Number.isInteger(Number(text)) && Number(text) > 0;

function invalidNumber({ max, min, timeout }: TestsOptions): string | undefined {
  if (!isPositive(max)) return t('strength.invalidMax');
  if (min !== undefined && !(isPositive(min) && Number(min) <= 100)) return t('strength.invalidMin');
  return isPositive(timeout) ? undefined : t('cli.invalidTimeout');
}

/** Una sola línea que se reescribe; en un archivo o en CI solo estorbaría. */
function progressLine(): Pick<TestStrengthOptions, 'onProgress'> & { clear(): void } {
  if (!process.stderr.isTTY) return { clear: () => {} };
  const write = (text: string) => process.stderr.write(`\r\x1b[K${text}`);
  return {
    clear: () => { write(''); },
    onProgress: ({ done, total, seconds }) => {
      write(chalk.gray(t('strength.progress', { p0: done + 1, p1: total, p2: Math.max(1, Math.ceil((total - done) * seconds)) })));
    },
  };
}

function explain(outcome: Exclude<TestStrengthOutcome, { ok: true }>): number {
  const { reason, database, output } = outcome;
  const text = t(`strength.blocked.${reason}`, { p0: database?.name ?? '', p1: database?.host ?? '' });
  console.error(reason === 'no-changed-files' || reason === 'nothing-to-change' ? chalk.yellow(text) : chalk.red(text));
  if (output) console.error(chalk.gray(output.replace(/^/gm, '    ')));
  // Sin nada que revisar no hay un problema: una rama puede cambiar solo textos.
  if (reason === 'no-changed-files' || reason === 'nothing-to-change') return 0;
  return reason === 'remote-database' || reason === 'no-git' ? 2 : 1;
}

async function runTests(root: string, opts: TestsOptions): Promise<number> {
  const problem = fs.existsSync(root) ? invalidNumber(opts) : t('cli.missingPath', { p0: root });
  if (problem) {
    console.error(chalk.red(problem));
    return 2;
  }
  console.log(chalk.gray(t('strength.running')));
  const { clear, onProgress } = progressLine();
  const outcome = await checkTests(root, {
    config: opts.config, all: opts.all, files: opts.file, max: Number(opts.max), timeoutSeconds: Number(opts.timeout),
    allowRemoteDatabase: opts.allowRemoteDb, onProgress,
  }).finally(clear);
  if (!outcome.ok) return explain(outcome);
  printTestStrength(outcome);
  if (opts.output) writeJson(opts.output, outcome);
  return outcome.score.percent < Number(opts.min ?? 0) ? 1 : 0;
}

export function registerTests(program: Command): void {
  program
    .command('tests')
    .description(t('strength.command'))
    .argument('[path]', t('cli.path'), '.')
    .option('--all', t('strength.all'))
    .option('--file <file>', t('strength.file'), (file: string, files: string[]) => [...files, file], [])
    .option('--max <n>', t('strength.max'), '30')
    .option('--min <n>', t('strength.min'))
    .option('--timeout <seconds>', t('strength.timeout'), '600')
    .option('--allow-remote-db', t('strength.allowRemote'))
    .option('-c, --config <file>', t('cli.config'), 'autopsia.config.json')
    .option('-o, --output <file>', t('cli.output'))
    .action(async (target: string, opts: TestsOptions) => { process.exitCode = await runTests(path.resolve(target), opts); });
}
