import { useCallback, useMemo } from 'react';
import type { BranchActions } from '../components/BranchMenu';
import type { useBranches } from './useBranches';

interface Situation {
  root: string | null;
  branches: ReturnType<typeof useBranches>;
  /** Rama que se revisa sin cambiarse a ella */
  viewing: string | null;
  /** Cambia lo que se mira; null es la carpeta */
  show: (branch: string | null) => void;
  isOpen: (root: string) => boolean;
  /** Detiene la comprobación en marcha */
  cancel: () => Promise<void>;
  runScan: (root: string, options?: { branch?: string | null }) => Promise<void>;
}

/** Lo que se puede hacer con las ramas del proyecto abierto. */
export function useBranchActions({ root, branches, viewing, show, isOpen, cancel, runScan }: Situation): BranchActions {
  const { state, switchTo, catchUp, ask } = branches;

  const view = useCallback(async (name: string | null) => {
    if (!root) return;
    const branch = name === state?.current ? null : name;
    show(branch);
    await runScan(root, { branch });
  }, [root, state, show, runScan]);

  /** Algo mueve los archivos de la carpeta: nada puede estar leyéndolos mientras tanto. */
  const moving = useCallback(async (move: (target: string) => Promise<void>) => {
    if (!root) return;
    await cancel();
    await move(root);
    if (!isOpen(root)) return;
    show(null);
    // El cambio ya está hecho: el análisis sigue por su cuenta y cuenta él mismo lo que le pase
    void runScan(root);
  }, [root, cancel, show, isOpen, runScan]);

  const askRemote = useCallback(async () => {
    if (!root) return;
    await ask(root);
    if (viewing) await runScan(root, { branch: viewing });
  }, [root, ask, viewing, runScan]);

  return useMemo(() => ({
    view, askRemote,
    switchTo: (name: string) => moving((target) => switchTo(target, name)),
    catchUp: () => moving(catchUp),
  }), [view, askRemote, moving, switchTo, catchUp]);
}
