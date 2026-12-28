import { blocks } from '../../domain/confidence';
import { acceptedOf, Limit } from '../../domain/verdict';
import { t } from '../../shared/i18n';
import { Ports } from '../ports';
import { PLAN_FILE, progressOf } from '../progress';
import { ScanOutcome, ScanSuccess } from '../scan';
import { findReleaseTools, ReleaseTools } from './commands';
import type { RunStep, StepId, VerifyOptions, VerifyStep } from './index';

const UNFINISHED = new Set(['unfinished', 'release-ready']);
/** El equipo no tiene con qué compilar: no dice nada malo del proyecto. */
const NO_TOOLS = /SDK location not found|ANDROID_HOME|JAVA_HOME|Unable to locate a Java|ENOENT|EACCES/;
const NO_DEVICE = /ENOENT|no devices|not enough devices|0 devices/i;

/** Los avisos que se toleran mientras se desarrolla dejan de valer al publicar, también los aceptados. */
function finishStep({ allViolations }: ScanSuccess): VerifyStep {
  const pending = allViolations.filter((violation) => UNFINISHED.has(violation.rule) && blocks(violation)).length;
  return { id: 'finish', status: pending > 0 ? 'failed' : 'passed', detail: t('verify.finishDetail', { p0: pending }) };
}

/**
 * El plan es opcional: sirve a quien quiere que Autopsia compruebe también que
 * no falta nada. Las tareas de SpecKit no frenan: pueden ser de versiones futuras.
 */
function planStep(ports: Ports, scan: ScanSuccess): VerifyStep {
  if (!ports.openFolder(scan.result.root).exists(PLAN_FILE)) return { id: 'plan', status: 'not-applicable', detail: t('verify.optionalPlan') };
  const progress = progressOf(ports, scan);
  if (!progress || progress.total === 0) return { id: 'plan', status: 'not-applicable', detail: t('verify.optionalPlan') };
  const { done, total, percent } = progress;
  return { id: 'plan', status: done === total ? 'passed' : 'failed', detail: t('verify.planDetail', { p0: percent, p1: done, p2: total }) };
}

const skipped = (id: StepId): VerifyStep => ({ id, status: 'missing', detail: t('verify.skipped') });

interface ReleaseContext {
  root: string;
  scan: ScanOutcome;
  /** Comprobaciones que ya se hicieron */
  basic: VerifyStep[];
  run: RunStep;
  options: Pick<VerifyOptions, 'known' | 'only' | 'isAutomatic'>;
}

export interface ReleaseEvidence {
  steps: VerifyStep[];
  limits: Limit[];
}

async function buildStep({ build, needsBuild }: ReleaseTools, run: RunStep): Promise<VerifyStep> {
  const step = await run('build', build, needsBuild ? 'verify.missingBuild' : 'verify.notNeeded', needsBuild ? 'missing' : 'not-applicable');
  if (step.status !== 'failed' || !NO_TOOLS.test(step.output ?? '')) return step;
  return { ...step, status: 'missing', detail: t('verify.missingBuildTools', { p0: build[0].label }) };
}

/** Sin nadie que recorra la app no se afirma que falle: se dice que esa parte no está comprobada. */
async function flowsStep({ flows, hasScreens }: ReleaseTools, run: RunStep): Promise<VerifyStep> {
  if (!hasScreens) return { id: 'flows', status: 'not-applicable', detail: t('verify.notNeeded') };
  const step = await run('flows', flows, 'verify.missingFlows', 'not-applicable');
  const lacksDevice = step.status === 'failed' && flows[0].program === 'maestro' && NO_DEVICE.test(step.output ?? '');
  return lacksDevice ? { id: 'flows', status: 'not-applicable', detail: t('verify.missingMaestro', { p0: flows[0].args[1] }) } : step;
}

/** Lo que conviene saber aunque salga «Listo». */
function limitsOf({ hasIos, hasScreens }: ReleaseTools, steps: VerifyStep[], scan: ScanOutcome): Limit[] {
  const passed = (id: VerifyStep['id']): boolean => steps.some((step) => step.id === id && step.status === 'passed');
  const tolerated = scan.ok ? acceptedOf(scan.result).length : 0;
  const unread = scan.ok ? scan.result.configWarnings?.find(({ diagnostic }) => diagnostic?.message.code === 'smell.skippedJs')?.diagnostic?.message.params.p0 : undefined;
  return [
    ...(passed('tests') ? [{ code: 'limit.logic' as const, params: {} }] : []),
    ...(hasIos ? [{ code: 'limit.ios' as const, params: {} }] : []),
    ...(hasScreens && !passed('flows') ? [{ code: 'limit.flows' as const, params: {} }] : []),
    ...(scan.ok && scan.result.source?.isDirty ? [{ code: 'limit.dirty' as const, params: {} }] : []),
    ...(unread !== undefined ? [{ code: 'limit.unread' as const, params: { p0: unread } }] : []),
    ...(tolerated > 0 ? [{ code: 'limit.tolerated' as const, params: { p0: tolerated } }] : []),
  ];
}

/** Compilar y recorrer la app tarda: solo se hace cuando lo demás ya no falla. */
export async function releaseSteps(ports: Ports, { root, scan, basic, run, options }: ReleaseContext): Promise<ReleaseEvidence> {
  const tools = findReleaseTools(ports.openFolder(root));
  const known = scan.ok ? [finishStep(scan), planStep(ports, scan)] : [skipped('finish'), skipped('plan')];
  const limits = limitsOf(tools, basic, scan);
  const isAsked = options.only !== undefined || options.known?.some(({ id }) => id === 'build');
  if (!isAsked && [...basic, ...known].some((step) => step.status === 'failed')) return { steps: [...known, skipped('build')], limits };
  // Compilar Android ocupa el equipo varios minutos: que lo decida la persona
  if (!isAsked && options.isAutomatic && tools.build.some(({ folder }) => folder === 'android')) return { steps: [...known, { id: 'build', status: 'missing', detail: t('verify.buildOnRequest'), isOnRequest: true }], limits };
  const built = await buildStep(tools, run);
  if (built.status !== 'passed' && built.status !== 'not-applicable') return { steps: [...known, built], limits };
  const flows = await flowsStep(tools, run);
  return { steps: [...known, built, flows], limits: limitsOf(tools, [...basic, flows], scan) };
}
