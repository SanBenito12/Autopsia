import { DiagnosticMessage } from '../shared/i18n';
import { blocks, confidenceOf, needsReview } from './confidence';
import { AnalysisIssue, AnalysisIssueKind, Confidence, ScanResult, Violation } from './types';

/** `ready`: todo pasó. `not-ready`: algo falla. `unchecked`: nada falla, pero falta demostrar una parte. */
export type VerdictState = 'ready' | 'not-ready' | 'unchecked';
/** `blocks` impide publicar, `review` lo tiene que decidir una persona y `later` puede esperar. */
export type Weight = 'blocks' | 'review' | 'later';

export type ProofId = 'scan' | 'types' | 'lint' | 'tests' | 'finish' | 'plan' | 'build' | 'flows';
export type ProofStatus = 'passed' | 'failed' | 'missing' | 'not-applicable';
export interface Proof { id: ProofId; status: ProofStatus }

/** El mismo problema en varios sitios cuenta como una sola cosa por hacer. */
export interface FindingGroup {
  /** Código del mensaje: `rule.unusedExport` */
  code: string;
  rule: string;
  weight: Weight;
  confidence: Confidence;
  violations: Violation[];
}

export interface Verdict {
  state: VerdictState;
  groups: FindingGroup[];
  counts: Record<Weight, number>;
  failed: ProofId[];
  missing: ProofId[];
}

export const weightOf = (violation: Violation): Weight => {
  if (blocks(violation)) return 'blocks';
  return needsReview(violation) ? 'review' : 'later';
};

/** Lo que expone datos o rompe la app va antes que lo que solo complica mantenerla. */
const URGENCY = [
  'security', 'broken-flow', 'react-hooks', 'runtime-safety', 'bug-risk', 'api-calls', 'contracts', 'memory-leak', 'release-ready', 'unfinished',
  'dependency-direction', 'direct-data-access', 'forbidden-external', 'domain-purity', 'feature-boundaries', 'circular-deps', 'test-quality',
];
const WEIGHTS: Weight[] = ['blocks', 'review', 'later'];
const CERTAINTY: Confidence[] = ['confirmed', 'probable', 'suggestion'];

const urgencyOf = (rule: string): number => {
  const position = URGENCY.indexOf(rule);
  return position === -1 ? URGENCY.length : position;
};

const byImportance = (a: FindingGroup, b: FindingGroup): number =>
  WEIGHTS.indexOf(a.weight) - WEIGHTS.indexOf(b.weight) || CERTAINTY.indexOf(a.confidence) - CERTAINTY.indexOf(b.confidence) ||
  urgencyOf(a.rule) - urgencyOf(b.rule) || b.violations.length - a.violations.length || a.code.localeCompare(b.code);

/** Junta los hallazgos iguales, lo más importante primero. */
export function groupFindings(violations: Violation[]): FindingGroup[] {
  const groups = new Map<string, FindingGroup>();
  for (const violation of violations) {
    const code = violation.diagnostic?.message.code ?? violation.rule;
    const weight = weightOf(violation);
    const confidence = confidenceOf(violation);
    const key = [code, weight, confidence].join('|');
    const group = groups.get(key) ?? { code, rule: violation.rule, weight, confidence, violations: [] };
    group.violations.push(violation);
    groups.set(key, group);
  }
  return [...groups.values()].sort(byImportance);
}

/** Dejan una parte del código sin leer. Un archivo sin capa, en cambio, sí se revisó. */
const BLIND_SPOTS: ReadonlySet<AnalysisIssueKind> = new Set<AnalysisIssueKind>(['empty-project', 'tsconfig-error', 'invalid-config', 'unresolved-import']);

/** Componentes `.vue` o `.svelte`: el motor no los lee, así que nadie los revisó. */
const isUnreadCode = ({ diagnostic }: AnalysisIssue): boolean => diagnostic?.message.code === 'smell.unsupportedFiles';

/** Partes del código que el análisis no pudo leer: con alguna, no se puede decir «Listo». */
export const blindSpotsOf = ({ analysis, configWarnings = [] }: Pick<ScanResult, 'analysis' | 'configWarnings'>): AnalysisIssue[] =>
  [...(analysis?.issues ?? []).filter(({ kind }) => BLIND_SPOTS.has(kind)), ...configWarnings.filter(isUnreadCode)];

/** Mientras se desarrolla se puede aceptar un botón vacío o un secreto; al publicar, ya no. */
const NEVER_TOLERATED = new Set(['unfinished', 'release-ready', 'security']);

export const publishingFindings = ({ violations, tolerated = [] }: Pick<ScanResult, 'violations' | 'tolerated'>): Violation[] =>
  [...violations, ...tolerated.filter((violation) => NEVER_TOLERATED.has(violation.rule) && blocks(violation))];

/** Lo que solo demuestran las herramientas del proyecto: el análisis rápido no las ejecuta. */
const NEEDS_RUNNING: ProofId[] = ['types', 'lint', 'tests', 'build'];

const quickProofs = (result: Pick<ScanResult, 'analysis' | 'configWarnings'>): Proof[] => [
  { id: 'scan', status: blindSpotsOf(result).length > 0 ? 'missing' : 'passed' },
  ...NEEDS_RUNNING.map((id): Proof => ({ id, status: 'missing' })),
];

/**
 * ¿Se puede publicar? Sin `proofs` es la revisión rápida, que puede decir que
 * algo falla, pero nunca que todo está listo.
 */
export function judge(result: Pick<ScanResult, 'violations' | 'tolerated' | 'analysis' | 'configWarnings'>, proofs: Proof[] = quickProofs(result)): Verdict {
  const groups = groupFindings(publishingFindings(result));
  const count = (weight: Weight) => groups.filter((group) => group.weight === weight).reduce((total, group) => total + group.violations.length, 0);
  const counts = { blocks: count('blocks'), review: count('review'), later: count('later') };
  const having = (status: ProofStatus) => proofs.filter((proof) => proof.status === status).map(({ id }) => id);
  const failed = having('failed');
  const missing = having('missing');
  const isUnproven = missing.length > 0 || counts.review > 0;
  const state = counts.blocks > 0 || failed.length > 0 ? 'not-ready' : isUnproven ? 'unchecked' : 'ready';
  return { state, groups, counts, failed, missing };
}

/** Algo que el veredicto no cubre aunque todo lo demás pase. */
export type Limit = DiagnosticMessage;
