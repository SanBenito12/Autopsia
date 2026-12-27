import { useCallback, useEffect, useRef, useState } from 'react';
import type { EngineResult, Lang, RecentProject, ScanFail, ScanOk, ScanResponse } from '@shared/types';
import { errorMessage } from '../lib/errors';
import { api } from '../platform/api';

export type ScanState =
  | { kind: 'idle' }
  | { kind: 'ok'; data: ScanOk }
  | { kind: 'fail'; error: ScanFail['error'] }
  | { kind: 'engine'; message: string };

const IDLE: ScanState = { kind: 'idle' };

function toScanState(response: EngineResult<ScanResponse>): ScanState {
  if (!response.ok) return { kind: 'engine', message: response.message };
  return response.value.ok ? { kind: 'ok', data: response.value } : { kind: 'fail', error: response.value.error };
}

export const isMissingConfig = (scan: ScanState): boolean => scan.kind === 'fail' && scan.error.code === 'missing-config';

/** Lo que se recuerda en la lista de recientes; un fallo del motor no dice nada del proyecto. */
function statusOf(scan: ScanState): Pick<RecentProject, 'status' | 'newCount'> | null {
  if (scan.kind === 'fail') return { status: isMissingConfig(scan) ? 'no-config' : 'error' };
  if (scan.kind !== 'ok') return null;
  const { totalFiles, violations } = scan.data.result;
  if (totalFiles === 0 || (!violations.length && scan.data.result.analysis?.complete === false)) return { status: 'error', newCount: 0 };
  return { status: violations.length > 0 ? 'issues' : 'clean', newCount: violations.length };
}

/** Proyecto abierto: su escaneo, la vigilancia de cambios y la lista de recientes. */
export function useProject(lang: Lang, onError: (error: unknown) => void) {
  const [recents, setRecents] = useState<RecentProject[]>([]);
  const [root, setRoot] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanState>(IDLE);
  const [loading, setLoading] = useState(false);
  const [watching, setWatching] = useState(false);
  // Solo cuenta el último escaneo pedido: los anteriores se descartan al llegar.
  const latest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    api.recents().then((list) => { if (!cancelled) setRecents(list); }).catch(onError);
    return () => { cancelled = true; };
  }, [onError]);

  const runScan = useCallback(async (target: string, language: Lang = lang) => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const next = toScanState(await api.scan(target, language));
      if (latest.current !== request) return;
      setScan(next);
      const status = statusOf(next);
      if (status) {
        const list = await api.rememberStatus(target, status.status, status.newCount);
        if (latest.current === request) setRecents(list);
      }
    } catch (error) {
      if (latest.current === request) setScan({ kind: 'engine', message: errorMessage(error) });
    } finally {
      if (latest.current === request) setLoading(false);
    }
  }, [lang]);

  const close = useCallback((next: string | null) => {
    latest.current++;
    setRoot(next);
    setScan(IDLE);
    setLoading(false);
    setWatching(false);
    return api.watch(null);
  }, []);

  const open = useCallback(async (target: string) => {
    await Promise.all([close(target), runScan(target)]);
  }, [close, runScan]);

  const toggleWatch = useCallback(async () => {
    if (!root) return;
    await api.watch(watching ? null : root);
    setWatching(!watching);
  }, [root, watching]);

  const forget = useCallback(async (target: string) => {
    setRecents(await api.forgetRecent(target));
    if (target === root) await close(null);
  }, [root, close]);

  const rename = useCallback(async (target: string, name: string) => setRecents(await api.renameRecent(target, name)), []);

  return { recents, root, scan, loading, watching, runScan, open, close, toggleWatch, forget, rename };
}

export type Project = ReturnType<typeof useProject>;
