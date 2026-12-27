import * as path from 'path';
import { MessageKey, t } from '../../shared/i18n';
import { Command, Ports } from '../ports';
import { ScanOutcome, scanProject } from '../scan';
import { findProjectTools } from './commands';
import { releaseSteps } from './release';

/**
 * `autopsia verify` — reúne la evidencia que el análisis estático no puede dar
 * solo: comprueba tipos, lint y tests con las herramientas del propio proyecto.
 */
export type StepId = 'scan' | 'types' | 'lint' | 'tests' | 'finish' | 'plan' | 'build' | 'flows';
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
  /** Añade lo que hace falta para publicar: plan, nada a medias, compilación y flujos. */
  release?: boolean;
}

export type RunStep = (id: StepId, commands: Command[], reason: MessageKey, status?: StepStatus) => Promise<VerifyStep>;

const DEFAULT_TIMEOUT_SECONDS = 600;
const OUTPUT_LINES = 20;

function scanStep(outcome: ScanOutcome): VerifyStep {
  if (!outcome.ok) return { id: 'scan', status: 'failed', detail: outcome.error.message.trim() };
  const { violations, tolerated, analysis } = outcome.result;
  const errors = violations.filter((v) => v.severity === 'error').length;
  const params = { p0: errors, p1: violations.length - errors, p2: tolerated?.length ?? 0 };
  if (errors > 0) return { id: 'scan', status: 'failed', detail: t('verify.scanDetail', params) };
  return analysis?.complete
    ? { id: 'scan', status: 'passed', detail: t('verify.scanDetail', params) }
    : { id: 'scan', status: 'missing', detail: t('verify.scanIncomplete', params) };
}

/** Unos tests en verde no son evidencia si parte de ellos no puede fallar. */
function weighTests(step: VerifyStep, outcome: ScanOutcome): VerifyStep {
  const hollow = outcome.ok ? outcome.result.violations.filter((v) => v.rule === 'test-quality').length : 0;
  if (step.status !== 'passed' || hollow === 0) return step;
  return { ...step, status: 'missing', detail: t('verify.hollowTests', { p0: step.detail, p1: hollow }) };
}

const lastLines = (output: string): string => output.trimEnd().split('\n').slice(-OUTPUT_LINES).join('\n');

/** Ejecuta los comandos de un paso en orden y se detiene en el primero que falla. */
async function runStep(ports: Ports, id: StepId, commands: Command[], where: { root: string; timeoutSeconds: number }): Promise<VerifyStep> {
  const started = Date.now();
  const elapsed = (label: string) => t('verify.seconds', { p0: label, p1: ((Date.now() - started) / 1000).toFixed(1) });
  for (const command of commands) {
    const { code, timedOut, output } = await ports.runCommand(command, where.root, where.timeoutSeconds);
    if (code === 0) continue;
    const detail = timedOut ? t('verify.timeout', { p0: command.label, p1: where.timeoutSeconds }) : elapsed(command.label);
    return { id, status: 'failed', detail, output: lastLines(output) };
  }
  const labels = [...new Set(commands.map((command) => command.label))].join(', ');
  return { id, status: 'passed', detail: elapsed(labels) };
}

function verdictOf(steps: VerifyStep[]): VerifyVerdict {
  const has = (status: StepStatus) => steps.some((step) => step.status === status);
  if (has('failed')) return 'failed';
  return has('missing') ? 'incomplete' : 'passed';
}

export async function verifyProject(ports: Ports, scanPath: string, options: VerifyOptions = {}): Promise<VerifyReport> {
  const root = path.resolve(scanPath);
  const where = { root, timeoutSeconds: options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS };
  const tools = findProjectTools(ports.openFolder(root), options);

  const step: RunStep = async (id, commands, reason, status = 'missing') =>
    commands.length > 0 ? runStep(ports, id, commands, where) : { id, status, detail: t(reason) };

  const outcome = scanProject(ports, root, { config: options.config, tsconfig: options.tsconfig, detect: options.release });
  const [types, lint, tests] = await Promise.all([
    tools.usesTypescript
      ? step('types', tools.types, 'verify.missingTypes')
      : step('types', tools.types, 'verify.notApplicable', 'not-applicable'),
    step('lint', tools.lint, 'verify.missingLint'),
    step('tests', tools.tests, 'verify.missingTests'),
  ]);
  const basic = [scanStep(outcome), types, lint, weighTests(tests, outcome)];
  const steps = options.release ? [...basic, ...await releaseSteps(ports, { root, scan: outcome, basic, run: step })] : basic;
  return { schemaVersion: 1, root, verdict: verdictOf(steps), steps };
}
