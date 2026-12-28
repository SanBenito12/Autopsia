import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckOptions, CheckView, Lang, ProofId, ReadyView } from '@shared/types';
import { api } from '../platform/api';

/** Avance de la comprobación completa; ausente si no hay ninguna en marcha. */
export interface Progress {
  root: string;
  /** Empezó sola: puede dejar su sitio a otra */
  isAutomatic: boolean;
  running: ProofId[];
  done: CheckView[];
}

/** Comprobación completa: su avance y el último resultado de cada proyecto, también el de otros días. */
export function useReady(lang: Lang) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [results, setResults] = useState<Record<string, ReadyView>>({});
  // Solo cuenta la última pedida
  const latest = useRef(0);

  useEffect(() => api.onEngineEvent((event) => setProgress((current) => {
    if (current?.root !== event.root) return current;
    if (event.kind === 'check-started') return { ...current, running: [...current.running, event.id] };
    return { ...current, running: current.running.filter((id) => id !== event.check.id), done: [...current.done, event.check] };
  })), []);

  /** Recupera lo que se comprobó otro día. Lo de esta sesión manda. */
  const recall = useCallback(async (root: string) => {
    const saved = await api.savedCheck(root);
    if (saved) setResults((all) => ({ [root]: saved, ...all }));
  }, []);

  /** null si se canceló o si otra ocupó su lugar. */
  const run = useCallback(async (root: string, options: CheckOptions = {}): Promise<ReadyView | null> => {
    const request = ++latest.current;
    setProgress({ root, isAutomatic: options.isAutomatic ?? false, running: [], done: [] });
    try {
      const response = await api.ready(root, options, lang);
      if (latest.current !== request) return null;
      if (!response.ok) throw new Error(response.message);
      const view = response.value;
      if (view) setResults((all) => ({ ...all, [root]: view }));
      return view;
    } finally {
      if (latest.current === request) setProgress(null);
    }
  }, [lang]);

  const cancel = useCallback(async () => {
    latest.current++;
    setProgress(null);
    await api.cancelReady();
  }, []);

  return { progress, results, recall, run, cancel };
}
