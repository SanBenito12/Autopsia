import * as path from 'path';
import { AnalysisIssue, FileNode, ScanResult, SourceVersion, Technology } from '../../domain/types';
import { blindSpotsOf, countsOf, judge, Limit, Proof, ProofId, ProofStatus, publishingFindings, Verdict } from '../../domain/verdict';
import { MessageKey, t } from '../../shared/i18n';
import { countsText } from '../../shared/i18n/counts';
import { Command, Ports } from '../ports';
import { ScanOutcome, scanProject } from '../scan';
import { findProjectTools } from './commands';
import { lackingHere, ownFilesAtFault, Remedy } from './environment';
import { failureCount, tellingLines } from './output';
import { installCommand, prismaGenerate } from './packages';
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
  /** Los primeros errores cuando falla */
  output?: string;
  /** Orden que deja el equipo listo para esta comprobación */
  remedy?: Remedy;
  /** Puede correr ya, pero tarda tanto que lo decide la persona */
  isOnRequest?: boolean;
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
  /** Análisis de este mismo código, si ya se hizo */
  scanned?: ScanOutcome;
  /** Se llaman al empezar y al terminar cada comprobación, para enseñar el avance. */
  onStep?: (id: StepId) => void;
  onStepDone?: (step: VerifyStep) => void;
  /** Comprobaciones que ya se hicieron con este mismo código: no se repiten. */
  known?: VerifyStep[];
  /** Corre solo esta; las demás se quedan como estaban. */
  only?: StepId;
  /** No empieza por su cuenta lo que tarda minutos, como compilar Android. */
  isAutomatic?: boolean;
  /** Detiene lo que esté corriendo y no empieza nada más. */
  signal?: AbortSignal;
}

export type RunStep = (id: StepId, commands: Command[], reason: MessageKey, status?: StepStatus) => Promise<VerifyStep>;

const DEFAULT_TIMEOUT_SECONDS = 600;

/** Lo que dice el análisis, contado como una comprobación más. Con algo por mirar, está pendiente. */
export function codeStep(result: ScanResult): VerifyStep {
  const found = publishingFindings(result);
  const counts = countsOf(found);
  const detail = found.length === 0 ? t('verify.scanClean') : countsText(counts);
  if (counts.blocks > 0) return { id: 'scan', status: 'failed', detail };
  if (blindSpotsOf(result).length > 0) return { id: 'scan', status: 'missing', detail: t('verify.scanIncomplete') };
  return { id: 'scan', status: counts.review > 0 ? 'missing' : 'passed', detail };
}

/** `verify` es la revisión rápida: lo que hay que mirar solo cuenta al preguntar si está listo. */
function scanStep(outcome: ScanOutcome, isRelease = false): VerifyStep {
  if (!outcome.ok) return { id: 'scan', status: 'failed', detail: outcome.error.message.trim() };
  const step = codeStep(outcome.result);
  return !isRelease && step.status === 'missing' && blindSpotsOf(outcome.result).length === 0 ? { ...step, status: 'passed' } : step;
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

/** Prepara el equipo para una comprobación. Devuelve lo que salió mal, o undefined si ya está. */
export async function applyRemedy(ports: Ports, scanPath: string, kind: Remedy['kind'], timeoutSeconds = DEFAULT_TIMEOUT_SECONDS): Promise<string | undefined> {
  const project = ports.openFolder(path.resolve(scanPath));
  const command = kind === 'install' ? installCommand(project) : prismaGenerate(project);
  if (!command) return t('verify.notInstalled', { p0: 'prisma generate' });
  const { code, output } = await ports.runCommand(command, project.root, timeoutSeconds);
  return code === 0 ? undefined : tellingLines('build', output);
}

/** Ejecuta los comandos de un paso en orden y se detiene en el primero que falla. */
async function runStep(ports: Ports, id: StepId, commands: Command[], where: { root: string; timeoutSeconds: number; signal?: AbortSignal }): Promise<VerifyStep> {
  const started = Date.now();
  const elapsed = (label: string) => t('verify.seconds', { p0: label, p1: ((Date.now() - started) / 1000).toFixed(1) });
  for (const command of commands) {
    const { code, timedOut, output } = await ports.runCommand(command, where.root, where.timeoutSeconds, where.signal);
    if (code === 0) continue;
    const project = ports.openFolder(where.root);
    const lacking = lackingHere(output, command, project);
    if (lacking) return { id, status: 'missing', ...lacking };
    const own = id === 'lint' ? ownFilesAtFault(output) : [];
    const failure = own.length > 0 ? t('verify.ownFiles', { p0: own.join(', ') }) : [...failureCount(id, output, project), elapsed(command.label)].join(' · ');
    const detail = timedOut ? t('verify.timeout', { p0: command.label, p1: where.timeoutSeconds }) : failure;
    return { id, status: 'failed', detail, output: tellingLines(id, output) };
  }
  const labels = [...new Set(commands.map((command) => command.label))].join(', ');
  return { id, status: 'passed', detail: elapsed(labels) };
}

function verdictOf(steps: VerifyStep[]): VerifyVerdict {
  const has = (status: StepStatus) => steps.some((step) => step.status === status);
  if (has('failed')) return 'failed';
  return has('missing') ? 'incomplete' : 'passed';
}

/** Lo que ya se sabe de una comprobación, si no es la que se pidió. */
function knownStep(id: StepId, { only, known = [] }: VerifyOptions): VerifyStep | undefined {
  if (id === only) return undefined;
  const before = known.find((step) => step.id === id);
  // Las pantallas se recorren sobre lo compilado: van con la compilación
  if (before || !only || (only === 'build' && id === 'flows')) return before;
  return { id, status: 'missing', detail: t('verify.notRun') };
}

/** Si a los tipos les falta algo de este equipo, lo que falle después puede ser por eso mismo: no se culpa al código. */
const excused = (step: VerifyStep, { status, detail, remedy }: VerifyStep): VerifyStep =>
  step.status === 'failed' && status === 'missing' && remedy ? { ...step, status, remedy, detail: t('verify.blockedBy', { p0: detail }) } : step;

export async function verifyProject(ports: Ports, scanPath: string, options: VerifyOptions = {}): Promise<VerifyReport> {
  const root = path.resolve(scanPath);
  const where = { root, timeoutSeconds: options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS, signal: options.signal };
  const tools = findProjectTools(ports.openFolder(root), options);

  const known = (id: StepId): VerifyStep | undefined => knownStep(id, options);
  const step: RunStep = async (id, commands, reason, status = 'missing') => {
    const before = known(id);
    if (before) {
      options.onStepDone?.(before);
      return before;
    }
    if (commands.length === 0 || options.signal?.aborted) {
      const isNotInstalled = reason === 'verify.missingTypes';
      return { id, status, detail: t(reason), ...(isNotInstalled && { remedy: { kind: 'install' as const, command: installCommand(ports.openFolder(root)) } }) };
    }
    options.onStep?.(id);
    const done = await runStep(ports, id, commands, where);
    options.onStepDone?.(done);
    return done;
  };

  options.onStep?.('scan');
  const outcome = options.scanned ?? scanProject(ports, root, { config: options.config, tsconfig: options.tsconfig, detect: true });
  const scanned = scanStep(outcome, options.release);
  options.onStepDone?.(scanned);
  const [types, lint] = await Promise.all([
    tools.usesTypescript
      ? step('types', tools.types, 'verify.missingTypes')
      : step('types', tools.types, 'verify.notApplicable', 'not-applicable'),
    tools.usesLinter
      ? step('lint', tools.lint, 'verify.missingLint')
      : step('lint', tools.lint, 'verify.noLinter', 'not-applicable'),
  ]);
  // Los tests van solos: con el equipo ocupado, los que miden tiempos fallan sin que el código esté mal
  const ran = await step('tests', tools.tests, 'verify.missingTests');
  const tests = known('tests') ? ran : weighTests(ran, outcome);
  const basic = [scanned, types, excused(lint, types), excused(tests, types)];
  const release = options.release ? await releaseSteps(ports, { root, scan: outcome, basic, run: step, options }) : { steps: [], limits: [] };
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
