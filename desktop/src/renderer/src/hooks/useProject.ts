import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EngineResult, Lang, RecentProject, ScanFail, ScanOk, ScanResponse, SourceVersion } from '@shared/types';
import { errorMessage } from '../lib/errors';
import { judgementOf, type Judgement } from '../lib/judgement';
import { api } from '../platform/api';
import { useReady } from './useReady';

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

/** Lo que se recuerda en la lista de proyectos; un fallo del motor no dice nada del proyecto. */
function statusOf(scan: ScanState, judgement: Judgement | null): Pick<RecentProject, 'status' | 'newCount'> | null {
  if (scan.kind === 'fail') return { status: 'error' };
  if (scan.kind !== 'ok' || !judgement) return null;
  if (scan.data.result.totalFiles === 0) return { status: 'error' };
  return { status: judgement.state, newCount: judgement.counts.blocks };
}

const isSame = (a: SourceVersion, b: SourceVersion): boolean => a.branch === b.branch && a.commit === b.commit;

/** Avisa si, al volver a la ventana, la carpeta ya está en otra rama o commit. */
function useBranchChange(root: string | null, analyzed: SourceVersion | undefined): SourceVersion | null {
  const [current, setCurrent] = useState<SourceVersion | null>(null);
  useEffect(() => {
    setCurrent(null);
    if (!root || !analyzed) return;
    let cancelled = false;
    const show = (found: SourceVersion | null) => { if (!cancelled) setCurrent(found); };
    const check = () => {
      api.source(root).then((response) => {
        if (response.ok) show(response.value && !isSame(response.value, analyzed) ? response.value : null);
      }).catch(() => show(null)); // sin respuesta no se sabe nada nuevo
    };
    window.addEventListener('focus', check);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', check);
    };
  }, [root, analyzed]);
  return current;
}

/** Proyecto abierto: su análisis, la comprobación completa, la vigilancia de cambios y la lista de recientes. */
export function useProject(lang: Lang, onError: (error: unknown) => void) {
  const [recents, setRecents] = useState<RecentProject[]>([]);
  const [root, setRoot] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanState>(IDLE);
  const [loading, setLoading] = useState(false);
  const [watching, setWatching] = useState(false);
  const ready = useReady(lang);
  // Solo cuenta el último análisis pedido: los anteriores se descartan al llegar.
  const latest = useRef(0);
  const opened = useRef<string | null>(null);

  const data = scan.kind === 'ok' ? scan.data : null;
  const proof = root ? ready.results[root] ?? null : null;
  const judgement = useMemo(() => data && judgementOf(data, proof), [data, proof]);
  const movedTo = useBranchChange(root, data?.result.source);

  useEffect(() => {
    let cancelled = false;
    api.recents().then((list) => { if (!cancelled) setRecents(list); }).catch(onError);
    return () => { cancelled = true; };
  }, [onError]);

  useEffect(() => {
    const status = statusOf(scan, judgement);
    if (!root || !status) return;
    let cancelled = false;
    api.rememberStatus(root, status.status, status.newCount).then((list) => { if (!cancelled) setRecents(list); }).catch(onError);
    return () => { cancelled = true; };
  }, [root, scan, judgement, onError]);

  const runScan = useCallback(async (target: string, language: Lang = lang) => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const next = toScanState(await api.scan(target, language));
      if (latest.current === request) setScan(next);
    } catch (error) {
      if (latest.current === request) setScan({ kind: 'engine', message: errorMessage(error) });
    } finally {
      if (latest.current === request) setLoading(false);
    }
  }, [lang]);

  const close = useCallback((next: string | null) => {
    latest.current++;
    opened.current = next;
    setRoot(next);
    setScan(IDLE);
    setLoading(false);
    setWatching(false);
    return api.watch(null);
  }, []);

  const open = useCallback(async (target: string) => {
    await Promise.all([close(target), runScan(target)]);
  }, [close, runScan]);

  /** Lo que se comprueba es el código de ahora: si el análisis se quedó atrás, se repite, salvo que ya se mire otro proyecto. */
  const checkAll = useCallback(async () => {
    if (!root) return null;
    const view = await ready.run(root);
    if (view && view.fingerprint !== data?.fingerprint && opened.current === root) await runScan(root);
    return view;
  }, [root, ready.run, data, runScan]);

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

  return {
    recents, root, scan, data, judgement, loading, watching, movedTo, progress: ready.progress?.root === root ? ready.progress : null,
    runScan, open, close, checkAll, cancelCheck: ready.cancel, toggleWatch, forget, rename,
  };
}

export type Project = ReturnType<typeof useProject>;
