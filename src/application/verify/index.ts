import * as path from 'path';
import { blocks } from '../../domain/confidence';
import { AnalysisIssue, FileNode, SourceVersion, Technology } from '../../domain/types';
import { blindSpotsOf, judge, Limit, Proof, ProofId, ProofStatus, publishingFindings, Verdict } from '../../domain/verdict';
import { MessageKey, t } from '../../shared/i18n';
import { Command, Ports } from '../ports';
import { ScanOutcome, scanProject } from '../scan';
import { findProjectTools } from './commands';
import { lackingHere, ownFilesAtFault } from './environment';
import { releaseSteps } from './release';

/**
 * `autopsia verify` — reúne la evidencia que el análisis estático no puede dar
 * solo: comprueba tipos, lint y tests con las herramientas del propio proyecto.
 */
export type StepId = ProofId;
export type StepStatus = ProofStatus;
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
  /** Versión del código para la que vale. */
  source?: SourceVersion;
  technologies?: Technology[];
  /** Partes del código que no se pudieron leer */
  unread?: AnalysisIssue[];
  /** Hallazgos agrupados y estado final; ausente si no se pudo analizar. */
  judgement?: Verdict;
  /** Lo que no cubre ni siquiera un «Listo» */
  limits: Limit[];
}

export interface VerifyOptions {
  config?: string;
  tsconfig?: string;
  timeoutSeconds?: number;
  /** Añade lo que hace falta para publicar: plan, nada a medias, compilación y flujos. */
  release?: boolean;
  /** Se llaman al empezar y al terminar cada comprobación, para enseñar el avance. */
  onStep?: (id: StepId) => void;
  onStepDone?: (step: VerifyStep) => void;
  /** Detiene lo que esté corriendo y no empieza nada más. */
  signal?: AbortSignal;
}

export type RunStep = (id: StepId, commands: Command[], reason: MessageKey, status?: StepStatus) => Promise<VerifyStep>;

const DEFAULT_TIMEOUT_SECONDS = 600;
const OUTPUT_LINES = 20;

function scanStep(outcome: ScanOutcome): VerifyStep {
  if (!outcome.ok) return { id: 'scan', status: 'failed', detail: outcome.error.message.trim() };
  const { result } = outcome;
  const found = publishingFindings(result);
  const blocking = found.filter(blocks).length;
  const params = { p0: blocking, p1: found.length - blocking };
  if (blocking > 0) return { id: 'scan', status: 'failed', detail: t('verify.scanDetail', params) };
  return blindSpotsOf(result).length > 0
    ? { id: 'scan', status: 'missing', detail: t('verify.scanIncomplete') }
    : { id: 'scan', status: 'passed', detail: found.length === 0 ? t('verify.scanClean') : t('verify.scanLater', { p0: found.length }) };
}

const HOLLOW = new Set(['rule.testNoAssert', 'rule.testTautology', 'rule.testWeak', 'rule.testSwallowed', 'rule.testConditional', 'rule.testAssertsMock']);

/** Unos tests en verde no son evidencia si no hay ninguno o si la mayoría no puede fallar. */
function weighTests(step: VerifyStep, outcome: ScanOutcome): VerifyStep {
  if (step.status !== 'passed' || !outcome.ok) return step;
  const hollow = outcome.allViolations.filter((violation) => HOLLOW.has(violation.diagnostic?.message.code ?? '')).length;
  const total = outcome.tests.reduce((sum: number, { testCount = 0 }: FileNode) => sum + testCount, 0);
  if (total === 0) return { ...step, status: 'missing', detail: t('verify.noTests') };
  const detail = t(hollow > 0 ? 'verify.testCount' : 'verify.testTotal', { p0: step.detail, p1: total, p2: hollow });
  return hollow * 2 > total ? { ...step, status: 'missing', detail: t('verify.hollowTests', { p0: step.detail, p1: hollow }) } : { ...step, detail };
}

/** Un archivo del proyecto; `> node lint.js` y `$ tsc` solo repiten la orden. */
const NAMES_FILE = /^(?![>$] ).*[\w-]\.(json|css|astro|vue|[cm]?[jt]sx?)\b/;

/** El final de la salida y, si quedó más arriba, la primera línea que dice en qué archivo está el problema. */
function tellingLines(output: string): string {
  const lines = output.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');
  const last = lines.slice(-OUTPUT_LINES);
  const where = last.some((line) => NAMES_FILE.test(line)) ? undefined : lines.find((line) => NAMES_FILE.test(line));
  return (where ? [where, '…', ...last] : last).join('\n');
}

/** Ejecuta los comandos de un paso en orden y se detiene en el primero que falla. */
async function runStep(ports: Ports, id: StepId, commands: Command[], where: { root: string; timeoutSeconds: number; signal?: AbortSignal }): Promise<VerifyStep> {
  const started = Date.now();
  const elapsed = (label: string) => t('verify.seconds', { p0: label, p1: ((Date.now() - started) / 1000).toFixed(1) });
  for (const command of commands) {
    const { code, timedOut, output } = await ports.runCommand(command, where.root, where.timeoutSeconds, where.signal);
    if (code === 0) continue;
    const lacking = lackingHere(output, command.label);
    if (lacking) return { id, status: 'missing', detail: lacking };
    const own = id === 'lint' ? ownFilesAtFault(output) : [];
    const failure = own.length > 0 ? t('verify.ownFiles', { p0: own.join(', ') }) : elapsed(command.label);
    const detail = timedOut ? t('verify.timeout', { p0: command.label, p1: where.timeoutSeconds }) : failure;
    return { id, status: 'failed', detail, output: tellingLines(output) };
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
  const where = { root, timeoutSeconds: options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS, signal: options.signal };
  const tools = findProjectTools(ports.openFolder(root), options);

  const step: RunStep = async (id, commands, reason, status = 'missing') => {
    if (commands.length === 0 || options.signal?.aborted) return { id, status, detail: t(reason) };
    options.onStep?.(id);
    const done = await runStep(ports, id, commands, where);
    options.onStepDone?.(done);
    return done;
  };

  options.onStep?.('scan');
  const outcome = scanProject(ports, root, { config: options.config, tsconfig: options.tsconfig, detect: true });
  options.onStepDone?.(scanStep(outcome));
  const [types, lint, tests] = await Promise.all([
    tools.usesTypescript
      ? step('types', tools.types, 'verify.missingTypes')
      : step('types', tools.types, 'verify.notApplicable', 'not-applicable'),
    tools.usesLinter
      ? step('lint', tools.lint, 'verify.missingLint')
      : step('lint', tools.lint, 'verify.noLinter', 'not-applicable'),
    step('tests', tools.tests, 'verify.missingTests'),
  ]);
  const basic = [scanStep(outcome), types, lint, weighTests(tests, outcome)];
  const release = options.release ? await releaseSteps(ports, { root, scan: outcome, basic, run: step }) : { steps: [], limits: [] };
  const steps = [...basic, ...release.steps];
  // Sin compilar no se puede decir «Listo», aunque lo demás pase
  const proofs: Proof[] = options.release ? steps : [...steps, { id: 'build', status: 'missing' }];
  return {
    schemaVersion: 1, root, verdict: verdictOf(steps), steps, limits: release.limits,
    ...(outcome.ok && {
      source: outcome.result.source, technologies: outcome.result.technologies, unread: blindSpotsOf(outcome.result), judgement: judge(outcome.result, proofs),
    }),
  };
}
