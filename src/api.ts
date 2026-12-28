/**
 * API programática sin efectos al importarse (a diferencia de index.ts, que
 * arranca la CLI). Conecta los casos de uso con el disco, el compilador y los
 * procesos reales. La consumen la CLI y la app de escritorio.
 */
import { isDeepStrictEqual } from 'node:util';
import { createGraphSession } from './infrastructure/scanner';
import * as path from 'path';
import * as doctor from './application/doctor';
import * as init from './application/init';
import { Ports } from './application/ports';
import * as progress from './application/progress';
import * as files from './application/project-files';
import * as release from './application/release';
import * as scan from './application/scan';
import * as ci from './application/setup-ci';
import * as strength from './application/test-strength';
import * as verify from './application/verify';
import type { Remedy } from './application/verify/environment';
import { AutopsiaConfig, ScanResult, Violation } from './domain/types';
import { analyzer } from './infrastructure/analyzer';
import { runCommand } from './infrastructure/command-runner';
import { loadD3 } from './infrastructure/d3-assets';
import { fingerprintOf } from './infrastructure/fingerprint';
import { changedFiles, sourceVersion } from './infrastructure/git';
import { technologiesOf } from './infrastructure/stack';
import { openFolder } from './infrastructure/project-folder';
import { openRepository } from './infrastructure/repository';
import { openSandbox } from './infrastructure/sandbox';
import { renderHtml } from './presentation/viewer';

const ports: Ports = { openFolder, analyzer, runCommand, openSandbox, changedFiles, sourceVersion, technologiesOf, openRepository };

export const scanProject = (scanPath: string, options?: scan.ScanProjectOptions): scan.ScanOutcome =>
  scan.scanProject(ports, scanPath, options);
export const diagnose = (root: string, config?: string, tsconfig?: string): doctor.DoctorReport =>
  doctor.diagnose(ports, root, config, tsconfig);
export const initProject = (root: string, force?: boolean, options?: init.InitOptions): init.InitResult =>
  init.initProject(ports, root, force, options);
export const measureConfigCoverage = (root: string, config: AutopsiaConfig): init.InitCoverage =>
  init.measureConfigCoverage(ports, root, config);
export const verifyProject = (root: string, options?: verify.VerifyOptions): Promise<verify.VerifyReport> =>
  verify.verifyProject(ports, root, options);
export const applyRemedy = (root: string, kind: Remedy['kind']): Promise<string | undefined> => verify.applyRemedy(ports, root, kind);
export const scanBranch = (root: string, branch: string): release.BranchScan => release.scanBranch(ports, root, branch);
export const checkProgress = (root: string, options?: scan.ScanProjectOptions): progress.ProgressOutcome =>
  progress.checkProgress(ports, root, options);
export const initPlan = (root: string, options?: scan.ScanProjectOptions): progress.InitPlanResult =>
  progress.initPlan(ports, root, options);
export const checkTests = (root: string, options?: strength.TestStrengthOptions): Promise<strength.TestStrengthOutcome> =>
  strength.checkTests(ports, root, process.env, options);
export const setupCi = (root: string, options?: { force?: boolean; dryRun?: boolean }): ci.SetupCiResult =>
  ci.setupCi(ports, root, options);
export const checkRelease = (root: string, options?: release.ReleaseOptions): release.ReleaseOutcome =>
  release.checkRelease(ports, root, options);
export const problemsIn = (root: string, branch: string, config?: string): Violation[] | undefined =>
  release.problemsIn(ports, root, branch, config);
export const loadBaseline = (root: string) => files.loadBaseline(openFolder(root));
export const setAccepted = (root: string, violation: Violation, isAccepted: boolean): void => files.setAccepted(openFolder(root), violation, isAccepted);
export const saveBaseline = (root: string, violations: Violation[]): string => files.saveBaseline(openFolder(root), violations);
/** La ruta es relativa a la carpeta actual, como cualquier argumento de la CLI. */
export const loadReport = (file: string): ScanResult => files.loadReport(openFolder(path.resolve()), file);
export const loadTsconfigIssues = (root: string) => analyzer.loadTsconfig(root).issues;
export const generateHtml = (result: ScanResult): string => renderHtml(result, loadD3());

export type { DoctorIssue, DoctorReport } from './application/doctor';
export type { InitCoverage, InitOptions, InitPreset, InitResult } from './application/init';
export type { DetectedLayer } from './application/init/layer-detection';
export type { ScanError, ScanErrorCode, ScanOutcome, ScanProjectOptions, ScanSuccess } from './application/scan';
export type { BranchScan, ReleaseOptions, ReleaseOutcome } from './application/release';
export type { InitPlanResult, ProgressOutcome } from './application/progress';
export type { TestStrengthOptions, TestStrengthOutcome, TestStrengthReport } from './application/test-strength';
export type { Remedy } from './application/verify/environment';
export type { VerifyOptions, VerifyReport, VerifyStep, VerifyVerdict } from './application/verify';
export { baselinePath } from './application/project-files';
export { BASELINE_FILE } from './domain/baseline';
export { compareReports } from './domain/comparison';
export { analysisCoveragePercent } from './domain/coverage';
export { ARCH_RULES, CLEAN_CODE_RULES, computeFeatureHealth, computeReadiness, inferFeatureOrFlow, UI_QUALITY_RULES } from './domain/readiness';
export type { ProgressReport } from './domain/progress';
export { ALL_RULES } from './domain/rules/run';
export * from './domain/types';
export { blocks, confidenceOf, needsReview } from './domain/confidence';
export type { ReleaseReport, ReleaseState, ReleaseStep } from './domain/release';
export { isSameCode } from './domain/fingerprint';
export { codeStep } from './application/verify';
export { acceptedOf, blindSpotsOf, groupFindings, isWorthShowing, judge, weightOf } from './domain/verdict';
export type { FindingGroup, Limit, Proof, ProofId, ProofStatus, Verdict, VerdictState, Weight } from './domain/verdict';
export { openInBrowser } from './infrastructure/browser';
export { startWatcher } from './infrastructure/watcher';
export { violationEdges } from './presentation/viewer';
export { format, getLocale, present, setLocale } from './shared/i18n';
export type { Locale } from './shared/i18n';
export { titleOf } from './shared/i18n';
export { fingerprintOf, sourceVersion };
export { branchState, catchUp, fetchBranches, fileInVersion, switchBranch } from './infrastructure/branches';
export type { Branch, BranchState } from './domain/branches';
export { affectedByLayer } from './domain/health';

function comparable(outcome: scan.ScanOutcome) {
  return outcome.ok ? { ...outcome, result: { ...outcome.result, scannedAt: '' } } : outcome;
}

/** La sesión solo conserva el último proyecto. scanProject siempre comienza desde cero. */
export function createScanSession(mode = process.env.AUTOPSIA_INCREMENTAL) {
  const cache = createGraphSession();
  const local = { ...ports, analyzer: { ...analyzer, analyze: cache.analyze } };
  let disabled = mode === 'off';
  function disable() {
    cache.clear();
    disabled = true;
  }
  function run(target: string, options: scan.ScanProjectOptions = {}): scan.ScanOutcome {
    if (disabled) return scanProject(target, options);
    const silent = { ...options, onScanStart: undefined };
    let outcome: scan.ScanOutcome;
    try {
      outcome = scan.scanProject(local, target, options);
    } catch {
      disable();
      return scanProject(target, silent);
    }
    if (!outcome.ok) cache.clear();
    if (mode !== 'verify') return outcome;
    const reference = scanProject(target, silent);
    if (!isDeepStrictEqual(comparable(reference), comparable(outcome))) disable();
    return reference;
  }
  return {
    scan: run, clear: cache.clear,
    get reused() { return cache.reused; },
    get disabled() { return disabled; },
  };
}
