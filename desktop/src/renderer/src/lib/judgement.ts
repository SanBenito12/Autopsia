import { isSameCode } from '@core/domain/fingerprint';
import { groupFindings, isWorthShowing, publishingFindings, settle, todosOf as coreTodosOf, type Todo as CoreTodo } from '@core/domain/verdict';
import type { CheckView, FindingGroup, ProofId, ReadyView, ScanOk, VerdictView } from '@shared/types';

/** Lo que se sabe del proyecto ahora mismo: el análisis rápido y, si sigue valiendo, la comprobación completa. */
export interface Judgement extends VerdictView {
  checks: CheckView[];
  limits: string[];
  /** Los tipos, tests y demás ya se corrieron con este mismo código */
  isComplete: boolean;
}

/** Sin ejecutar nada, solo se puede hablar del código. */
const quickChecks = ({ code, verdict: { failed, missing } }: ScanOk): CheckView[] =>
  [code, ...[...failed, ...missing].filter((id) => id !== 'scan').map((id): CheckView => ({ id, status: 'missing', detail: '' }))];

/** Una comprobación solo cuenta para el código con el que se hizo. Lo que se haya aceptado después sí cambia la respuesta. */
export function judgementOf(scan: ScanOk, ready: ReadyView | null): Judgement {
  const { verdict, code, limits, fingerprint } = scan;
  if (!ready?.state || !isSameCode(ready.fingerprint, fingerprint)) return { ...verdict, checks: quickChecks(scan), limits: [], isComplete: false };
  const checks = ready.checks.map((check) => check.id === 'scan' ? code : check);
  return { ...verdict, ...settle(verdict.counts, verdict.blindSpots > 0, checks), checks: checks.filter(isWorthShowing), limits: [...ready.limits, ...limits], isComplete: true };
}

/** Todo lo demás pasó y solo queda compilar, que tarda y espera a que la persona lo pida. */
export const isBuildPending = ({ state, checks, missing }: Judgement): boolean =>
  state === 'unchecked' && missing.length === 1 && checks.some(({ id, isOnRequest }) => id === missing[0] && isOnRequest === true);

export type Todo = CoreTodo<CheckView> & { key: string };

export const keyOf = ({ code, weight, confidence }: FindingGroup): string => [code, weight, confidence].join('|');

const LISTED = 3;

const keyOfTodo = (todo: CoreTodo<CheckView>): string => todo.kind === 'findings' ? keyOf(todo.group) : todo.check.id;

/** Lo primero que hay que hacer, sin incluir lo que puede esperar. */
export function todosOf({ result }: ScanOk, { checks, isComplete }: Judgement): { first: Todo[]; rest: number } {
  const all = coreTodosOf(groupFindings(publishingFindings(result)), isComplete ? checks : []).map((todo): Todo => ({ ...todo, key: keyOfTodo(todo) }));
  return { first: all.slice(0, LISTED), rest: Math.max(0, all.length - LISTED) };
}

export const CHECK_LABELS = {
  scan: 'checkScan', types: 'checkTypes', lint: 'checkLint', tests: 'checkTests', build: 'checkBuild', flows: 'checkFlows', plan: 'checkPlan', finish: 'checkScan',
} as const satisfies Record<ProofId, string>;
