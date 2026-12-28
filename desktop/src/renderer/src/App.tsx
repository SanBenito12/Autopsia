import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang, MenuCommand, ProofId, Tab } from '@shared/types';
import { Sidebar } from './components/Sidebar';
import { Toasts, useToasts } from './components/Toasts';
import { useFolderDrop } from './hooks/useFolderDrop';
import { useProject, type Project } from './hooks/useProject';
import { AppProvider, type AppContext } from './lib/app-context';
import { errorMessage } from './lib/errors';
import { makeT } from './lib/i18n';
import { basename } from './lib/layers';
import { startTour, tourSeen } from './lib/tour';
import { api } from './platform/api';
import { readPreference, savePreference } from './platform/preferences';
import { ProjectView } from './views/ProjectView';
import { Welcome } from './views/Welcome';

/** Deja que el primer resultado se vea antes de ofrecer el recorrido. */
const TOUR_DELAY_MS = 700;

const VERDICT_TEXTS = { ready: 'verdictReady', 'not-ready': 'verdictNotReady', review: 'verdictReview', unchecked: 'verdictUnchecked' } as const;

function initialLang(): Lang {
  const saved = readPreference('lang');
  if (saved === 'es' || saved === 'en') return saved;
  return navigator.language.startsWith('es') ? 'es' : 'en';
}

/** Primera vez que se ve un resultado: ofrece el recorrido. */
function useFirstTour(hasResults: boolean, t: AppContext['t']): void {
  useEffect(() => {
    if (!hasResults || tourSeen()) return;
    const timer = setTimeout(() => startTour(t, true), TOUR_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hasResults, t]);
}

/** Vuelve a analizar cuando se guarda un archivo; si ya hay un análisis en marcha, espera a que acabe. */
function useWatch({ root, watching, loading, viewing }: Project, rescan: () => void, { t, toast }: AppContext): void {
  const isPending = useRef(false);
  useEffect(() => { isPending.current = false; }, [root, watching]);
  useEffect(() => {
    if (!isPending.current || loading) return;
    isPending.current = false;
    rescan();
  }, [loading, rescan]);
  useEffect(() => api.onWatchChange((file, target) => {
    if (target !== root || !watching || viewing) return;
    toast(t('changed', file));
    if (loading) isPending.current = true;
    else rescan();
  }), [toast, t, rescan, loading, watching, viewing, root]);
}

function useAppContext(lang: Lang, toast: AppContext['toast']): AppContext {
  return useMemo(() => {
    const t = makeT(lang);
    return { lang, t, toast, report: (error) => toast(t('engineError', errorMessage(error)), 'err') };
  }, [lang, toast]);
}

/** Lo que se puede hacer con el proyecto abierto desde la ventana o desde el menú. */
function useActions(project: Project, { lang, t, toast, report }: AppContext, setTab: (tab: Tab) => void) {
  const { root, open, rescan: analyze, toggleWatch, checkAll, autoCheck, setAutoCheck } = project;
  const openProject = useCallback((target: string) => {
    setTab('summary');
    open(target).catch(report);
  }, [open, report, setTab]);
  const pick = useCallback(() => {
    api.pickFolder(lang).then((folder) => { if (folder) openProject(folder); }).catch(report);
  }, [openProject, lang, report]);
  const rescan = useCallback(() => { analyze().catch(report); }, [analyze, report]);
  const switchWatch = useCallback(() => { toggleWatch().catch(report); }, [toggleWatch, report]);
  const switchAutoCheck = useCallback(() => { setAutoCheck(!autoCheck).catch(report); }, [autoCheck, setAutoCheck, report]);
  const exportAs = useCallback((kind: 'html' | 'json') => {
    if (!root) return;
    const save = kind === 'html' ? api.exportHtml : api.exportJson;
    save(root, lang).then((response) => {
      if (!response.ok) throw new Error(response.message);
      const file = response.value;
      if (file) toast(t('saved', basename(file)), 'ok', { label: t('reveal'), run: () => { api.revealInFinder(file).catch(report); } });
    }).catch(report);
  }, [root, lang, t, toast, report]);
  const runCheck = useCallback((only?: ProofId) => {
    const name = basename(root ?? '');
    checkAll(only).then((view) => {
      if (view && !view.fingerprint) toast(t('readyChanged'), 'err');
      else if (view?.state && !only) toast(t('readyDone', name, t(VERDICT_TEXTS[view.state]).toLowerCase()));
    }).catch(report);
  }, [root, checkAll, t, toast, report]);
  return { openProject, pick, rescan, switchWatch, switchAutoCheck, exportAs, runCheck };
}

export function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [tab, setTab] = useState<Tab>('summary');
  const { items, push, dismiss } = useToasts();
  const context = useAppContext(lang, push);
  const { t, report } = context;
  const project = useProject(lang, report);
  const { root, data } = project;
  const { openProject, pick, rescan, switchWatch, switchAutoCheck, exportAs, runCheck } = useActions(project, context, setTab);

  useEffect(() => {
    savePreference('lang', lang);
    document.documentElement.lang = lang;
    api.useLanguage(lang).catch(report);
  }, [lang, report]);
  useFirstTour(data !== null && data.result.totalFiles > 0, t);
  useWatch(project, rescan, context);

  useEffect(() => api.onOpenPath(openProject), [openProject]);
  useEffect(() => {
    // Al recogerla, el proceso principal la olvida: repetir la petición no la abre dos veces
    api.takePendingOpen().then((target) => { if (target) openProject(target); }).catch(report);
  }, [openProject, report]);
  const tour = useCallback(() => {
    setTab('summary');
    // El recorrido señala elementos del Resumen: tienen que estar ya en pantalla
    requestAnimationFrame(() => startTour(t, root !== null));
  }, [t, root]);
  useEffect(() => {
    const commands: Partial<Record<MenuCommand, () => void>> = { open: pick, rescan, export: () => exportAs('html'), 'toggle-watch': switchWatch, tour };
    return api.onMenu((command) => {
      if (command.startsWith('tab:')) setTab(command.slice('tab:'.length) as Tab);
      else commands[command]?.();
    });
  }, [pick, rescan, exportAs, switchWatch, tour]);
  const dragging = useFolderDrop(openProject);

  const changeLang = (next: Lang) => {
    setLang(next);
    project.rescan(next).catch(report);
  };
  const rename = (target: string, name: string) => { project.rename(target, name).catch(report); };

  return (
    <AppProvider value={context}>
      <div className="shell">
        <Sidebar
          recents={project.recents} current={root} onOpen={openProject} onPick={pick} onRename={rename} onLang={changeLang} onTour={tour}
          onHome={() => { project.close(null).catch(report); }} onForget={(target) => { project.forget(target).catch(report); }}
        />
        <div className="main">
          <div className="titlebar drag" />
          {root ? (
            <ProjectView
              key={root} root={root} project={project} tab={tab} onTab={setTab} onPick={pick} onRescan={rescan} onCheck={runCheck}
              actions={{ toggleWatch: switchWatch, toggleAutoCheck: switchAutoCheck, exportAs, rename: (name) => rename(root, name) }}
            />
          ) : <Welcome onPick={pick} dragging={dragging} />}
          {dragging && root && <div className="drop-overlay">{t('dropHere')}</div>}
          <Toasts items={items} onDismiss={dismiss} />
        </div>
      </div>
    </AppProvider>
  );
}
