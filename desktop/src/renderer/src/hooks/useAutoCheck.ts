import { codeOf, isSameCode } from '@core/domain/fingerprint';
import { useEffect, useRef } from 'react';
import type { CheckOptions, CheckView, ProofId, ReadyView, ScanOk } from '@shared/types';
import type { Progress } from './useReady';

interface Situation {
  root: string | null;
  data: ScanOk | null;
  proof: ReadyView | null;
  progress: Progress | null;
  isLoading: boolean;
  /** La persona ya pidió comprobar este proyecto y no lo ha desactivado */
  isOn: boolean;
}

const isDecided = ({ status }: CheckView): boolean => status === 'passed' || status === 'failed';
/** La compilación espera a lo demás o a la persona, y el código ya se acaba de leer. */
const NOT_RETRIED: ReadonlySet<ProofId> = new Set<ProofId>(['scan', 'build', 'flows']);
/** Falta algo que ayer tampoco estaba, como una variable: hoy puede que sí. */
const isWorthRetrying = ({ id, status }: CheckView): boolean => status === 'missing' && !NOT_RETRIED.has(id);

/** Unos tests que escriben en el proyecto lo cambian cada vez: sin límite, no acabaría nunca. */
const MAX_IN_A_ROW = 2;

/** Lo que hay que correr para el código que se está mirando; undefined si ya se sabe todo. */
function pendingFor({ fingerprint }: ScanOk, proof: ReadyView | null): CheckOptions | undefined {
  if (!proof?.state || !isSameCode(proof.fingerprint, fingerprint)) return { isAutomatic: true };
  return proof.checks.some(isWorthRetrying) ? { isAutomatic: true, known: proof.checks.filter(isDecided) } : undefined;
}

/** Corre sola la comprobación cuando el código que se mira todavía no tiene resultado. Una vez por versión del código. */
export function useAutoCheck({ root, data, proof, progress, isLoading, isOn }: Situation, check: (options: CheckOptions) => Promise<ReadyView | null>, onError: (error: unknown) => void): void {
  const tried = useRef(new Set<string>());
  const changes = useRef(0);
  useEffect(() => {
    if (!root || !data || !isOn || isLoading || data.version || data.result.totalFiles === 0) return;
    // Lo que la persona pidió no se interrumpe; lo automático del código anterior ya no sirve
    if (progress && !progress.isAutomatic) return;
    const key = `${root}|${codeOf(data.fingerprint)}`;
    const options = pendingFor(data, proof);
    if (!options || tried.current.has(key) || changes.current >= MAX_IN_A_ROW) return;
    tried.current.add(key);
    check(options).then((view) => {
      if (view) changes.current = view.fingerprint ? 0 : changes.current + 1;
    }).catch(onError);
  }, [root, data, proof, progress, isLoading, isOn, check, onError]);
}
