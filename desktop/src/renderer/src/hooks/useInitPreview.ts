import { useEffect, useState } from 'react';
import type { InitPreset, InitPreview } from '@shared/types';
import { api } from '../platform/api';

export const PRESETS: InitPreset[] = ['auto', 'react-native', 'expo', 'web', 'backend', 'feature-sliced'];

export interface Suggestion {
  preset: InitPreset;
  percent: number;
}

/** Punto de partida que clasifica más archivos que "Detectar", si lo hay. */
async function findBetterPreset(root: string): Promise<Suggestion | null> {
  const previews = await Promise.all(PRESETS.map(async (preset) => ({ preset, res: await api.initPreview(root, preset) })));
  const valid = previews.flatMap(({ preset, res }) => res.ok && !res.value.hasNoLayers ? [{ preset, percent: res.value.coverage.percent }] : []);
  const detected = valid.find(({ preset }) => preset === 'auto')?.percent ?? 0;
  const [best] = valid.sort((a, b) => b.percent - a.percent);
  return best && best.preset !== 'auto' && best.percent > detected + 1 ? best : null;
}

/** Vista previa de la configuración que se crearía, y si conviene otro punto de partida. */
export function useInitPreview(root: string, preset: InitPreset, onError: (error: unknown) => void) {
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [preview, setPreview] = useState<InitPreview | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setFailed(false);
    api.initPreview(root, preset).then((res) => {
      if (cancelled) return;
      if (res.ok) setPreview(res.value);
      else throw new Error(res.message);
    }).catch(error => {
      if (cancelled) return;
      setFailed(true);
      onError(error);
    });
    return () => { cancelled = true; };
  }, [root, preset, onError, attempt]);

  useEffect(() => {
    let cancelled = false;
    findBetterPreset(root).then((found) => { if (!cancelled) setSuggestion(found); }).catch(onError);
    return () => { cancelled = true; };
  }, [root, onError]);

  return { preview, suggestion, failed, retry: () => retry(n => n + 1) };
}
