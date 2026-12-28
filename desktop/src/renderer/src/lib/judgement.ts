import { groupFindings, isWorthShowing, publishingFindings, todosOf as coreTodosOf, type Todo as CoreTodo } from '@core/domain/verdict';
import type { CheckView, FindingGroup, ProofId, ReadyView, ScanOk, VerdictView } from '@shared/types';

/** Lo que se sabe del proyecto ahora mismo: el análisis rápido y, si sigue valiendo, la comprobación completa. */
export interface Judgement extends VerdictView {
  checks: CheckView[];
  limits: string[];
  /** Los tipos, tests y demás ya se corrieron con este mismo código */
  isComplete: boolean;
}

/** Sin ejecutar nada, solo se puede hablar del código. */
function quickChecks({ failed, missing, counts }: VerdictView): CheckView[] {
  const code: CheckView = { id: 'scan', status: counts.blocks > 0 ? 'failed' : missing.includes('scan') ? 'missing' : 'passed', detail: '' };
  const rest = [...failed, ...missing].filter((id) => id !== 'scan');
  return [code, ...rest.map((id): CheckView => ({ id, status: 'missing', detail: '' }))];
}

/** Una comprobación solo cuenta para el código con el que se hizo. */
export function judgementOf({ verdict, fingerprint }: ScanOk, ready: ReadyView | null): Judgement {
  if (!ready?.state || ready.fingerprint !== fingerprint) return { ...verdict, checks: quickChecks(verdict), limits: [], isComplete: false };
  const { state, failed = [], missing = [], checks, limits } = ready;
  return { ...verdict, state, failed, missing, checks: checks.filter(isWorthShowing), limits, isComplete: true };
}

/** Todo lo demás pasó y solo queda compilar, que tarda y espera a que la persona lo pida. */
export const isBuildPending = ({ state, checks, missing, counts }: Judgement): boolean =>
  state === 'unchecked' && counts.review === 0 && missing.length === 1 && checks.some(({ id, isOnRequest }) => id === missing[0] && isOnRequest === true);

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
