import { t } from '../../shared/i18n';
import { Ports } from '../ports';
import { progressOf } from '../progress';
import { ScanOutcome, ScanSuccess } from '../scan';
import { findReleaseTools } from './commands';
import type { RunStep, StepId, VerifyStep } from './index';

const UNFINISHED = new Set(['unfinished', 'release-ready']);
/** El equipo no tiene con qué compilar: no dice nada malo del proyecto. */
const NO_TOOLS = /SDK location not found|ANDROID_HOME|JAVA_HOME|Unable to locate a Java|ENOENT|EACCES/;

/** Los avisos que se toleran mientras se desarrolla dejan de valer al publicar, también los aceptados. */
function finishStep({ allViolations }: ScanSuccess): VerifyStep {
  const pending = allViolations.filter((violation) => UNFINISHED.has(violation.rule)).length;
  return { id: 'finish', status: pending > 0 ? 'failed' : 'passed', detail: t('verify.finishDetail', { p0: pending }) };
}

function planStep(ports: Ports, scan: ScanSuccess): VerifyStep {
  const progress = progressOf(ports, scan);
  if (!progress || progress.total === 0) return { id: 'plan', status: 'missing', detail: t('verify.missingPlan') };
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
}

/** Compilar y recorrer la app tarda: solo se hace cuando lo demás ya no falla. */
export async function releaseSteps(ports: Ports, { root, scan, basic, run }: ReleaseContext): Promise<VerifyStep[]> {
  const known = scan.ok ? [finishStep(scan), planStep(ports, scan)] : [skipped('finish'), skipped('plan')];
  if ([...basic, ...known].some((step) => step.status === 'failed')) return [...known, skipped('build'), skipped('flows')];
  const { build, flows, hasScreens } = findReleaseTools(ports.openFolder(root));
  const built = await run('build', build, hasScreens ? 'verify.missingBuild' : 'verify.notNeeded', hasScreens ? 'missing' : 'not-applicable');
  if (built.status === 'failed' && NO_TOOLS.test(built.output ?? '')) {
    return [...known, { ...built, status: 'missing', detail: t('verify.missingBuildTools', { p0: build[0].label }) }, skipped('flows')];
  }
  if (built.status === 'failed') return [...known, built, skipped('flows')];
  if (!hasScreens) return [...known, built, { id: 'flows', status: 'not-applicable', detail: t('verify.notNeeded') }];
  const walked = await run('flows', flows, 'verify.missingFlows');
  const lacksMaestro = walked.status === 'failed' && flows[0].program === 'maestro' && /ENOENT|no devices|not enough devices|0 devices/i.test(walked.output ?? '');
  return [...known, built, lacksMaestro ? { id: 'flows', status: 'missing', detail: t('verify.missingMaestro', { p0: flows[0].args[1] }) } : walked];
}
