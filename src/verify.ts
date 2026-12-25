import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import { t, MessageKey } from './i18n';
import { scanProject } from './scan';

/**
 * `autopsia verify` — reúne la evidencia que el análisis estático no puede dar
 * solo: comprueba tipos, lint y tests con las herramientas del propio proyecto.
 */
export type StepId = 'scan' | 'types' | 'lint' | 'tests';
export type StepStatus = 'passed' | 'failed' | 'missing' | 'not-applicable';
export type VerifyVerdict = 'passed' | 'incomplete' | 'failed';

export interface VerifyStep {
  id: StepId;
  status: StepStatus;
  detail: string;
  /** Últimas líneas de salida cuando falla */
  output?: string;
}

export interface VerifyReport {
  schemaVersion: 1;
  root: string;
  verdict: VerifyVerdict;
  steps: VerifyStep[];
}

export interface VerifyOptions {
  config?: string;
  tsconfig?: string;
  timeoutSeconds?: number;
}

interface Command {
  label: string;
  file: string;
  args: string[];
}

interface Manifest {
  packageManager?: string;
  scripts?: Record<string, string>;
}

const TYPE_SCRIPTS = ['typecheck', 'type-check', 'check-types', 'check:types', 'types:check', 'tsc'];
const LINT_SCRIPTS = ['lint:check', 'lint:ci', 'lint'];
const TEST_SCRIPTS = ['test:ci', 'test'];
/** Verificar no debe reescribir el código de nadie. */
const MUTATES_FILES = /--(fix|write|apply)\b/;
const NEVER_ENDS = /--watch(All)?\b(?!=false)/;
const PLACEHOLDER_TEST = /no test specified/i;
/** `tsc` sin `-b` ni `-p`: con un tsconfig de solo references no mira ningún archivo. */
const PLAIN_TSC = /^\s*tsc(\s+--noEmit)?\s*$/;
const OUTPUT_LINES = 20;

function readManifest(root: string): Manifest {
  const file = path.join(root, 'package.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) as Manifest : {};
}

function packageManager(root: string, manifest: Manifest): string {
  const declared = manifest.packageManager?.split('@')[0];
  if (declared && ['npm', 'yarn', 'pnpm', 'bun'].includes(declared)) return declared;
  const lockfiles: [string, string][] = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun']];
  return lockfiles.find(([lockfile]) => fs.existsSync(path.join(root, lockfile)))?.[1] ?? 'npm';
}

const UNSAFE_SCRIPTS = [MUTATES_FILES, NEVER_ENDS, PLACEHOLDER_TEST];

function findScript(root: string, manifest: Manifest, names: string[]): Command | undefined {
  const name = names.find((candidate) => {
    const body = manifest.scripts?.[candidate];
    return !!body && !UNSAFE_SCRIPTS.some((pattern) => pattern.test(body));
  });
  if (!name) return undefined;
  const manager = packageManager(root, manifest);
  return { label: `${manager} run ${name}`, file: manager, args: ['run', name] };
}

function localTool(root: string, relative: string, label: string, args: string[]): Command | undefined {
  const file = path.join(root, 'node_modules', relative);
  return fs.existsSync(file) ? { label, file: process.execPath, args: [file, ...args] } : undefined;
}

/**
 * Un tsconfig que solo tiene `references` (plantilla de Vite) no comprueba
 * ningún archivo con `tsc --noEmit`: hay que comprobar cada proyecto.
 */
function tsconfigTargets(root: string, explicit?: string): string[] {
  if (explicit) return [path.resolve(explicit)];
  const main = path.join(root, 'tsconfig.json');
  if (!fs.existsSync(main)) return [];
  const text = fs.readFileSync(main, 'utf-8');
  if (!/"files"\s*:\s*\[\s*\]/.test(text)) return [main];
  const references = [...text.matchAll(/"path"\s*:\s*"([^"]+)"/g)].map((match) => path.resolve(root, match[1]));
  return references.length > 0 ? references : [main];
}

const isSolution = (targets: string[], root: string): boolean =>
  targets.length > 0 && !targets.includes(path.join(root, 'tsconfig.json'));

/** Ejecuta sin shell (salvo Windows, donde los gestores son .cmd) y con tiempo límite. */
function run(command: Command, root: string, timeoutSeconds: number): Promise<{ code: number | null; timedOut: boolean; output: string }> {
  const isWindows = process.platform === 'win32';
  return new Promise((resolve) => {
    const child = spawn(command.file, command.args, {
      cwd: root,
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: isWindows && command.file !== process.execPath,
      // Grupo propio: al vencer el tiempo se detiene también lo que lanzó el script.
      detached: !isWindows,
    });
    let output = '';
    let timedOut = false;
    const collect = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-20_000); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      if (isWindows || child.pid === undefined) child.kill('SIGKILL');
      else process.kill(-child.pid, 'SIGKILL');
    }, timeoutSeconds * 1000);
    const finish = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, timedOut, output });
    };
    child.on('error', (error) => { output += error.message; finish(null); });
    child.on('close', finish);
  });
}

async function runStep(id: StepId, commands: Command[], root: string, timeoutSeconds: number): Promise<VerifyStep> {
  const started = Date.now();
  for (const command of commands) {
    const result = await run(command, root, timeoutSeconds);
    if (result.code === 0) continue;
    const detail = result.timedOut
      ? t('verify.timeout', { p0: command.label, p1: timeoutSeconds })
      : t('verify.seconds', { p0: command.label, p1: elapsed(started) });
    return { id, status: 'failed', detail, output: result.output.trimEnd().split('\n').slice(-OUTPUT_LINES).join('\n') };
  }
  const labels = [...new Set(commands.map((command) => command.label))].join(', ');
  return { id, status: 'passed', detail: t('verify.seconds', { p0: labels, p1: elapsed(started) }) };
}

const elapsed = (started: number): string => ((Date.now() - started) / 1000).toFixed(1);

function scanStep(root: string, options: VerifyOptions): VerifyStep {
  const outcome = scanProject(root, { config: options.config, tsconfig: options.tsconfig });
  if (!outcome.ok) return { id: 'scan', status: 'failed', detail: outcome.error.message.trim() };
  const { violations, tolerated, analysis } = outcome.result;
  const errors = violations.filter((v) => v.severity === 'error').length;
  const params = { p0: errors, p1: violations.length - errors, p2: tolerated?.length ?? 0 };
  if (errors > 0) return { id: 'scan', status: 'failed', detail: t('verify.scanDetail', params) };
  return analysis?.complete
    ? { id: 'scan', status: 'passed', detail: t('verify.scanDetail', params) }
    : { id: 'scan', status: 'missing', detail: t('verify.scanIncomplete', params) };
}

function typeCommands(root: string, manifest: Manifest, options: VerifyOptions): Command[] {
  const script = options.tsconfig ? undefined : findScript(root, manifest, TYPE_SCRIPTS);
  const targets = tsconfigTargets(root, options.tsconfig);
  const isBlind = script && isSolution(targets, root) && PLAIN_TSC.test(manifest.scripts?.[script.args[1]] ?? '');
  if (script && !isBlind) return [script];
  return targets
    .map((target) => localTool(root, 'typescript/bin/tsc', 'tsc --noEmit', ['--noEmit', '-p', target]))
    .filter((command): command is Command => command !== undefined);
}

export async function verifyProject(scanPath: string, options: VerifyOptions = {}): Promise<VerifyReport> {
  const root = path.resolve(scanPath);
  const manifest = readManifest(root);
  const timeoutSeconds = options.timeoutSeconds ?? 600;

  const lint = findScript(root, manifest, LINT_SCRIPTS) ??
    (LINT_SCRIPTS.some((name) => manifest.scripts?.[name]) ? localTool(root, 'eslint/bin/eslint.js', 'eslint .', ['.']) : undefined);
  const tests = findScript(root, manifest, TEST_SCRIPTS);
  const types = typeCommands(root, manifest, options);
  const usesTypescript = tsconfigTargets(root, options.tsconfig).length > 0;

  const stepOr = (id: StepId, commands: Command[], status: StepStatus, reason: MessageKey): Promise<VerifyStep> =>
    commands.length > 0 ? runStep(id, commands, root, timeoutSeconds) : Promise.resolve({ id, status, detail: t(reason) });

  const steps = [
    scanStep(root, options),
    ...await Promise.all([
      usesTypescript
        ? stepOr('types', types, 'missing', 'verify.missingTypes')
        : stepOr('types', types, 'not-applicable', 'verify.notApplicable'),
      stepOr('lint', lint ? [lint] : [], 'missing', 'verify.missingLint'),
      stepOr('tests', tests ? [tests] : [], 'missing', 'verify.missingTests'),
    ]),
  ];
  const verdict: VerifyVerdict = steps.some((step) => step.status === 'failed')
    ? 'failed'
    : steps.some((step) => step.status === 'missing') ? 'incomplete' : 'passed';
  return { schemaVersion: 1, root, verdict, steps };
}

const ICONS: Record<StepStatus, string> = {
  passed: chalk.green('✔'), failed: chalk.red('✖'), missing: chalk.yellow('⚠'), 'not-applicable': chalk.gray('–'),
};

export function printVerify(report: VerifyReport): void {
  console.log(`\n${chalk.bold(t('verify.title'))}\n`);
  for (const step of report.steps) {
    console.log(`  ${ICONS[step.status]} ${t(`verify.step.${step.id}` as const).padEnd(24)} ${chalk.gray(step.detail)}`);
    if (step.output) console.log(chalk.gray(step.output.split('\n').map((line) => `      ${line}`).join('\n')));
  }
  const color = report.verdict === 'passed' ? chalk.green.bold : report.verdict === 'failed' ? chalk.red.bold : chalk.yellow.bold;
  console.log(`\n  ${color(t(`verify.${report.verdict}` as const))}`);
  console.log(chalk.gray(t('verify.scope')) + '\n');
}
