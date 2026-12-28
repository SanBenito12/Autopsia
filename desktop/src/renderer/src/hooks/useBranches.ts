import { useCallback, useEffect, useState } from 'react';
import type { BranchState, EngineResult, Lang } from '@shared/types';
import { api } from '../platform/api';

function valueOf<T>(response: EngineResult<T>): T {
  if (!response.ok) throw new Error(response.message);
  return response.value;
}

/** Ramas del proyecto abierto. Se vuelven a leer cada vez que cambia `version`, el resumen del código analizado. */
export function useBranches(root: string | null, version: string | undefined, lang: Lang) {
  const [state, setState] = useState<BranchState | null>(null);

  const refresh = useCallback(async (target: string, isCurrent: () => boolean) => {
    const response = await api.branches(target);
    if (isCurrent()) setState(response.ok ? response.value : null);
  }, []);

  useEffect(() => { setState(null); }, [root]);
  useEffect(() => {
    if (!root) return;
    let isCurrent = true;
    const read = () => { refresh(root, () => isCurrent).catch(() => undefined); }; // sin respuesta no se sabe nada nuevo
    read();
    window.addEventListener('focus', read);
    return () => {
      isCurrent = false;
      window.removeEventListener('focus', read);
    };
  }, [root, version, refresh]);

  /** Mueve el repositorio y recuerda cómo quedó. Si Git se niega, falla con su explicación. */
  const move = useCallback(async (target: string, how: (target: string) => Promise<EngineResult<BranchState>>) => setState(valueOf(await how(target))), []);
  const switchTo = useCallback((target: string, name: string) => move(target, () => api.switchBranch(target, name, lang)), [move, lang]);
  const ask = useCallback((target: string) => move(target, () => api.fetchBranches(target, lang)), [move, lang]);
  const catchUp = useCallback((target: string) => move(target, () => api.catchUp(target, lang)), [move, lang]);
  return { state, switchTo, ask, catchUp };
}
