import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CheckOptions, CheckView, EngineResult, Lang, ProofId, ReadyView, RecentProject, RemedyKind, ScanFail, ScanOk, ScanResponse, Violation } from '@shared/types';
import { errorMessage } from '../lib/errors';
import { judgementOf, type Judgement } from '../lib/judgement';
import { api } from '../platform/api';
import { useAutoCheck } from './useAutoCheck';
import { useBranchActions } from './useBranchActions';
import { useBranches } from './useBranches';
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

/** Al volver a la ventana, mira si el código cambió mientras tanto: el editor, la terminal u otra rama. */
function useFreshness(root: string | null, data: ScanOk | null, isLoading: boolean, rescan: (root: string) => Promise<void>): void {
  useEffect(() => {
    if (!root || !data || isLoading || data.version) return;
    let isCurrent = true;
    const check = () => {
      api.fingerprint(root).then((response) => {
        if (isCurrent && response.ok && response.value !== data.fingerprint) return rescan(root);
        return undefined;
      }).catch(() => undefined); // sin respuesta no se sabe nada nuevo
    };
    window.addEventListener('focus', check);
    return () => {
      isCurrent = false;
      window.removeEventListener('focus', check);
    };
  }, [root, data, isLoading, rescan]);
}

/** Lo que ya se sabe del código de la carpeta, para correr solo una de las comprobaciones. */
const knownFor = (proof: ReadyView | null, data: ScanOk | null): CheckView[] => proof && proof.fingerprint === data?.fingerprint ? proof.checks : [];

/** Proyecto abierto: su análisis, la comprobación completa, la vigilancia de cambios y la lista de recientes. */
export function useProject(lang: Lang, onError: (error: unknown) => void) {
  const [recents, setRecents] = useState<RecentProject[]>([]);
  const [root, setRoot] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanState>(IDLE);
  const [loading, setLoading] = useState(false);
  const [watching, setWatching] = useState(false);
  /** Rama que se revisa sin cambiarse a ella; null si se mira la carpeta */
  const [viewing, setViewing] = useState<string | null>(null);
  const [fixing, setFixing] = useState<RemedyKind | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);
  const ready = useReady(lang);
  // Solo cuenta el último análisis pedido: los anteriores se descartan al llegar.
  const latest = useRef(0);
  const opened = useRef<string | null>(null);
  const { recall, run, cancel } = ready;
  const isAutomatic = ready.progress?.isAutomatic ?? false;

  const data = scan.kind === 'ok' ? scan.data : null;
  const proof = root ? ready.results[root] ?? null : null;
  const judgement = useMemo(() => data && judgementOf(data, proof), [data, proof]);
  const progress = ready.progress?.root === root ? ready.progress : null;
  const branches = useBranches(root, data?.version ? undefined : data?.fingerprint, lang);
  const autoCheck = recents.find((recent) => recent.root === root)?.autoCheck;

  useEffect(() => {
    let cancelled = false;
    api.recents().then((list) => { if (!cancelled) setRecents(list); }).catch(onError);
    return () => { cancelled = true; };
  }, [onError]);

  useEffect(() => {
    const status = statusOf(scan, judgement);
    if (!root || !status || viewing) return;
    let cancelled = false;
    api.rememberStatus(root, status.status, status.newCount).then((list) => { if (!cancelled) setRecents(list); }).catch(onError);
    return () => { cancelled = true; };
  }, [root, scan, judgement, viewing, onError]);

  const runScan = useCallback(async (target: string, { language = lang, branch = null }: { language?: Lang; branch?: string | null } = {}) => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const next = toScanState(await (branch ? api.scanBranch(target, branch, language) : api.scan(target, language)));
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
    setViewing(null);
    // Lo que empezó solo en otro proyecto deja sitio a este
    return Promise.all([api.watch(null), isAutomatic ? cancel() : undefined]);
  }, [isAutomatic, cancel]);

  const open = useCallback(async (target: string) => {
    await Promise.all([close(target), recall(target)]);
    if (opened.current === target) await runScan(target);
  }, [close, recall, runScan]);

  /** Repite el análisis de lo que se está mirando: la carpeta u otra rama. */
  const rescan = useCallback((language?: Lang) => root ? runScan(root, { language, branch: viewing }) : Promise.resolve(), [root, viewing, runScan]);
  useFreshness(root, data, loading, runScan);

  /** Lo que se comprueba es el código de ahora: si el análisis se quedó atrás, se repite, salvo que ya se mire otro proyecto. */
  const check = useCallback(async (options: CheckOptions) => {
    if (!root) return null;
    const view = await run(root, options);
    if (view && view.fingerprint !== data?.fingerprint && opened.current === root) await runScan(root);
    return view;
  }, [root, run, data, runScan]);
  useAutoCheck({ root, data, proof, progress: ready.progress, isLoading: loading || fixing !== null || isAccepting, isOn: autoCheck === true }, check, onError);

  const setAutoCheck = useCallback(async (isOn: boolean) => {
    if (root) setRecents(await api.setAutoCheck(root, isOn));
  }, [root]);

  /** La primera vez que se pide, queda dicho que en este proyecto se puede correr sola. */
  const checkAll = useCallback(async (only?: ProofId) => {
    const running = check(only ? { only, known: knownFor(proof, data) } : {});
    if (autoCheck === undefined) await setAutoCheck(true);
    return running;
  }, [autoCheck, setAutoCheck, check, proof, data]);

  /** Prepara el equipo y repite lo que no se pudo comprobar. Devuelve lo que salió mal. */
  const fix = useCallback(async (kind: RemedyKind): Promise<string | null> => {
    if (!root) return null;
    setFixing(kind);
    try {
      const response = await api.applyRemedy(root, kind, lang);
      if (!response.ok) throw new Error(response.message);
      if (response.value !== null || opened.current !== root) return response.value;
      await runScan(root);
      await run(root, { known: knownFor(proof, data).filter(({ status }) => status === 'passed') });
      return null;
    } finally {
      setFixing(null);
    }
  }, [root, lang, runScan, run, proof, data]);

  /** Acepta un aviso ya revisado, o vuelve a contarlo. El código es el mismo: lo que ya se corrió sigue valiendo. */
  const setAccepted = useCallback(async (violation: Violation, isAccepted: boolean) => {
    if (!root) return;
    setIsAccepting(true);
    try {
      const response = await api.setAccepted(root, violation, isAccepted);
      if (!response.ok) throw new Error(response.message);
      const known = knownFor(proof, data);
      if (opened.current === root) await runScan(root);
      if (known.length > 0 && opened.current === root) await run(root, { known });
    } finally {
      setIsAccepting(false);
    }
  }, [root, proof, data, runScan, run]);

  const show = useCallback((branch: string | null) => {
    setViewing(branch);
    setScan(IDLE); // lo anterior bajo otro nombre confundiría
  }, []);
  const isOpen = useCallback((target: string) => opened.current === target, []);
  const branchActions = useBranchActions({ root, branches, viewing, show, isOpen, cancel, runScan });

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
    recents, root, scan, data, judgement, loading, watching, viewing, progress, fixing, isAccepting, setAccepted, autoCheck: autoCheck === true,
    branches: branches.state, rescan, open, close, checkAll, setAutoCheck, fix, cancelCheck: cancel, toggleWatch, forget, rename, branchActions,
  };
}

export type Project = ReturnType<typeof useProject>;
