import {
  affectedByLayer, analysisCoveragePercent, blindSpotsOf, blocks, DoctorIssue, DoctorReport, fingerprintOf, format, judge, loadBaseline,
  present, Proof, ReleaseReport, ScanResult, ScanSuccess, titleOf, VerifyReport, VerifyStep, Violation, violationEdges,
} from '@core/api';
import type { CheckView, DoctorIssueView, DoctorView, Lang, ReadyView, ReleaseView, ScanFail, ScanOk, Titles, VerdictView } from '../../shared/types';

/** Lo que la interfaz recibe ya viene en el idioma pedido: solo tiene que mostrarlo. */
const translate = (violations: Violation[], lang: Lang): Violation[] => violations.map((violation) => present(violation, lang));

function titlesOf(violations: Violation[], lang: Lang): Titles {
  return Object.fromEntries(violations.map((violation) => {
    const code = violation.diagnostic?.message.code ?? violation.rule;
    return [code, titleOf(code, violation.message, lang)];
  }));
}

function presentResult(result: ScanResult, lang: Lang): ScanResult {
  return {
    ...result,
    violations: translate(result.violations, lang),
    tolerated: result.tolerated && translate(result.tolerated, lang),
    configWarnings: result.configWarnings?.map((warning) => present(warning, lang)),
    analysis: result.analysis && { ...result.analysis, issues: result.analysis.issues.map((issue) => present(issue, lang)) },
  };
}

const verdictView = (result: ScanResult, proofs?: Proof[]): VerdictView => {
  const { state, counts, failed, missing } = judge(result, proofs);
  return { state, counts, failed, missing, blindSpots: blindSpotsOf(result).length };
};

export function scanView({ result, configPath, proposal }: ScanSuccess, lang: Lang, durationMs: number): ScanOk {
  return {
    ok: true,
    result: presentResult(result, lang),
    verdict: verdictView(result),
    titles: titlesOf([...result.violations, ...(result.tolerated ?? [])], lang),
    strengths: (result.strengths ?? []).map(({ code, params }) => format(code, params, lang)),
    fingerprint: fingerprintOf(result.root),
    configPath,
    ...(proposal && { proposal }),
    edges: violationEdges(result),
    affectedByLayer: affectedByLayer(result),
    coveragePercent: analysisCoveragePercent(result),
    hasBaseline: loadBaseline(result.root) !== null,
    durationMs,
  };
}

export const failView = (error: ScanFail['error'], lang: Lang): ScanFail => ({
  ok: false, error: { ...error, message: error.message.trim(), issues: error.issues?.map((issue) => present(issue, lang)) },
});

/** Lo que se dejó a medias ya sale como problema del código: no hace falta contarlo dos veces. */
const isShown = ({ id, status }: VerifyStep): boolean => id !== 'finish' && status !== 'not-applicable';

export const checkView = ({ id, status, detail, output }: VerifyStep): CheckView => ({ id, status, detail, ...(output && { output }) });

export function readyView({ steps, judgement, limits, source }: VerifyReport, fingerprint: string, lang: Lang): ReadyView {
  return {
    fingerprint,
    finishedAt: new Date().toISOString(),
    checks: steps.filter(isShown).map(checkView),
    limits: limits.map(({ code, params }) => format(code, params, lang)),
    ...(source && { source }),
    ...(judgement && { state: judgement.state, failed: judgement.failed, missing: judgement.missing }),
  };
}

export function doctorView(report: DoctorReport, lang: Lang): DoctorView {
  const { status, configPath, tsconfigPath, typescriptVersion, totalFiles, coverage, detected, issues, warnings } = report;
  const view = (issue: DoctorIssue): DoctorIssueView => {
    const { message, detail } = present(issue, lang);
    return { code: issue.code, file: issue.file, line: issue.line, message, detail, recommendation: format(issue.recommendationCode, {}, lang) };
  };
  return {
    status, configPath, tsconfigPath, typescriptVersion, totalFiles,
    classifiedFiles: coverage?.classifiedFiles ?? null,
    detected: detected.map(({ name, folders }) => ({ name, folders })),
    issues: issues.map(view),
    warnings: warnings.map(view),
  };
}

export function releaseView(report: ReleaseReport, branches: string[], lang: Lang): ReleaseView {
  const { from, to, state, conflicts, added, resolved, incoming, missing, isBehind, isEmpty, preparation, steps, daysSinceFetch } = report;
  const blocking = added.filter(blocks);
  const params = { p0: from.name, p1: to.name, p2: conflicts.length, p3: blocking.length };
  return {
    from: from.name, to: to.name, branches, state, isEmpty, resolved, incoming, preparation, conflicts,
    headline: format(`release.state.${state}`, params, lang),
    missing: isBehind ? missing : [],
    onlyMerges: !isBehind && !isEmpty && missing.length > 0,
    blocking: translate(blocking, lang),
    review: added.length - blocking.length,
    ...(daysSinceFetch !== undefined && { daysSinceFetch }),
    steps: steps.map(({ code, params: values, commands, link }) => ({ text: format(code, values, lang), commands, ...(link && { link }) })),
  };
}

export const comparisonView = (violations: { added: Violation[]; resolved: Violation[]; persistent: Violation[] }, lang: Lang) => ({
  added: translate(violations.added, lang), resolved: translate(violations.resolved, lang), persistent: translate(violations.persistent, lang),
});
