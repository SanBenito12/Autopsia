import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang } from '@shared/types';
import { Sidebar } from './components/Sidebar';
import { Toasts, useToasts } from './components/Toasts';
import { useFolderDrop } from './hooks/useFolderDrop';
import { isMissingConfig, useProject } from './hooks/useProject';
import { errorMessage } from './lib/errors';
import { makeT } from './lib/i18n';
import { basename } from './lib/layers';
import { startTour, tourSeen } from './lib/tour';
import { api } from './platform/api';
import { readPreference, savePreference } from './platform/preferences';
import { ProjectView, type Tab } from './views/ProjectView';
import { Welcome } from './views/Welcome';

/** Deja que el primer resultado se vea antes de ofrecer el recorrido. */
const TOUR_DELAY_MS = 700;

function initialLang(): Lang {
  const saved = readPreference('lang');
  if (saved === 'es' || saved === 'en') return saved;
  return navigator.language.startsWith('es') ? 'es' : 'en';
}

export function App() {
  const [lang, setLang] = useState<Lang>(initialLang);
  const t = useMemo(() => makeT(lang), [lang]);
  const [tab, setTab] = useState<Tab>('findings');
  const { items, push, dismiss } = useToasts();
  const report = useCallback((error: unknown) => push(t('engineError', errorMessage(error)), 'err'), [push, t]);
  const project = useProject(lang, report);
  const { root, scan, open, runScan, toggleWatch } = project;

  const openProject = useCallback((target: string) => {
    setTab('findings');
    open(target).catch(report);
  }, [open, report]);
  const pick = useCallback(() => {
    api.pickFolder().then((folder) => { if (folder) openProject(folder); }).catch(report);
  }, [openProject, report]);
  const rescan = useCallback(() => {
    if (root) runScan(root).catch(report);
  }, [root, runScan, report]);
  const switchWatch = useCallback(() => { toggleWatch().catch(report); }, [toggleWatch, report]);

  const exportReport = useCallback((kind: 'html' | 'json') => {
    if (!root) return;
    const save = kind === 'html' ? api.exportHtml : api.exportJson;
    save(root, lang).then((res) => {
      if (!res.ok) throw new Error(res.message);
      const file = res.value;
      if (file) push(t('saved', basename(file)), 'ok', { label: t('reveal'), run: () => { api.revealInFinder(file).catch(report); } });
    }).catch(report);
  }, [root, lang, t, push, report]);

  useEffect(() => {
    savePreference('lang', lang);
    document.documentElement.lang = lang;
  }, [lang]);

  // Sin configuración no hay hallazgos que enseñar: se ofrece crearla
  const needsConfig = isMissingConfig(scan);
  useEffect(() => { if (needsConfig) setTab('config'); }, [needsConfig]);

  // Primera vez que se ve un resultado: ofrece el recorrido completo
  const hasResults = scan.kind === 'ok' && scan.data.result.totalFiles > 0;
  useEffect(() => {
    if (!hasResults || tourSeen()) return;
    const timer = setTimeout(() => startTour(t, true), TOUR_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hasResults, t]);

  useEffect(() => api.onOpenPath(openProject), [openProject]);
  useEffect(() => {
    // Al recogerla, el proceso principal la olvida: repetir la petición no la abre dos veces
    api.takePendingOpen().then((target) => { if (target) openProject(target); }).catch(report);
  }, [openProject, report]);
  const pendingScan = useRef(false);
  useEffect(() => { pendingScan.current = false; }, [root, project.watching]);
  useEffect(() => {
    if (pendingScan.current && !project.loading) {
      pendingScan.current = false;
      rescan();
    }
  }, [project.loading, rescan]);
  useEffect(() => api.onWatchChange((file, target) => {
    if (target !== root || !project.watching) return;
    push(t('changed', file));
    if (project.loading) pendingScan.current = true;
    else rescan();
  }), [push, t, rescan, project.loading, project.watching, root]);
  useEffect(() => api.onMenu((command) => {
    if (command === 'open') pick();
    else if (command === 'rescan') rescan();
    else if (command === 'export') exportReport('html');
    else if (command === 'toggle-watch') switchWatch();
    else if (command === 'tour') startTour(t, root !== null);
    else setTab(command.slice('tab:'.length) as Tab);
  }), [pick, rescan, exportReport, switchWatch, t, root]);
  const dragging = useFolderDrop(openProject);

  const changeLang = (next: Lang) => {
    setLang(next);
    if (root) runScan(root, next).catch(report);
  };
  const rename = (target: string, name: string) => { project.rename(target, name).catch(report); };

  return (
    <div className="shell">
      <Sidebar
        t={t} lang={lang} recents={project.recents} current={root}
        onHome={() => project.close(null).catch(report)} onOpen={openProject} onPick={pick} onRename={rename} onLang={changeLang}
        onForget={(target) => { project.forget(target).catch(report); }}
        onTour={() => startTour(t, root !== null)}
      />
      <main className="main">
        <div className="titlebar drag" />
        {root ? (
          <ProjectView key={root}
            t={t} lang={lang} root={root} project={project} tab={tab} onTab={setTab} onPick={pick} onRescan={rescan}
            onToggleWatch={switchWatch} onExport={exportReport} onRename={(name) => rename(root, name)} toast={push}
          />
        ) : <Welcome t={t} onPick={pick} dragging={dragging} />}
        {dragging && root && <div className="drop-overlay">{t('dropHere')}</div>}
        <Toasts items={items} onDismiss={dismiss} />
      </main>
    </div>
  );
}
