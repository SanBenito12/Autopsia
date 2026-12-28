import { BrowserWindow, dialog, ipcMain, OpenDialogOptions } from 'electron';
import * as path from 'path';
import type { BranchPair, CheckOptions, InitPreset, Lang, ProjectStatus, RemedyKind, Violation } from '../shared/types';
import { EngineClient } from './engine-client';
import { openInEditor, readSnippet, revealInFinder, snippetOf } from './project-files';
import { forgetRecent, listRecents, renameRecent, setAutoCheck, setRecentStatus, touchRecent } from './recents';
import { saveCheck, savedCheck } from './saved-checks';

/** Lo que las peticiones de la interfaz necesitan del ciclo de vida de la app. */
export interface AppSession {
  engine: EngineClient;
  window(): BrowserWindow | null;
  takePendingOpen(): string | null;
  watch(root: string | null): void;
  /** Pone en ese idioma lo que no dibuja la interfaz, como el menú */
  useLanguage(lang: Lang): void;
}

const CANCELED = { ok: true, value: null } as const;

/** Ruta elegida en el diálogo, o null si se canceló. */
async function pickPath(win: BrowserWindow | null, options: OpenDialogOptions): Promise<string | null> {
  const { canceled, filePaths } = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options));
  return canceled ? null : filePaths[0] ?? null;
}

function registerEngine({ engine, window }: AppSession): void {
  ipcMain.handle('scan', (_e, root: string, lang: Lang) => {
    touchRecent(root);
    return engine.call('scan', root, lang);
  });
  ipcMain.handle('ready', async (_e, root: string, options: CheckOptions, lang: Lang) => {
    const response = await engine.call('ready', root, options, lang);
    if (response.ok && response.value) saveCheck(root, response.value);
    return response;
  });
  ipcMain.handle('savedCheck', (_e, root: string) => savedCheck(root));
  ipcMain.handle('applyRemedy', (_e, root: string, kind: RemedyKind, lang: Lang) => engine.call('applyRemedy', root, kind, lang));
  ipcMain.handle('fingerprint', (_e, root: string) => engine.call('fingerprint', root));
  ipcMain.handle('cancelReady', () => engine.cancelReady());
  ipcMain.handle('release', (_e, root: string, branches: BranchPair, lang: Lang) => engine.call('release', root, branches, lang));
  ipcMain.handle('doctor', (_e, root: string, lang: Lang) => engine.call('doctor', root, lang));
  ipcMain.handle('initPreview', (_e, root: string, preset: InitPreset) => engine.call('initPreview', root, preset));
  ipcMain.handle('initWrite', (_e, root: string, preset: InitPreset, force: boolean) => engine.call('initWrite', root, preset, force));
  ipcMain.handle('setAccepted', (_e, root: string, violation: Violation, isAccepted: boolean) => engine.call('setAccepted', root, violation, isAccepted));
  ipcMain.handle('updateBaseline', (_e, root: string) => engine.call('updateBaseline', root));
  ipcMain.handle('compare', async (_e, root: string, lang: Lang) => {
    const report = await pickPath(window(), {
      title: lang === 'es' ? 'Comparar con un reporte JSON anterior' : 'Compare with a previous JSON report',
      defaultPath: root,
      properties: ['openFile'],
      filters: [{ name: lang === 'es' ? 'Reporte de Autopsia' : 'Autopsia report', extensions: ['json'] }],
    });
    return report ? engine.call('compare', root, report, lang) : CANCELED;
  });
}

function registerBranches({ engine }: AppSession): void {
  ipcMain.handle('branches', (_e, root: string) => engine.call('branches', root));
  ipcMain.handle('switchBranch', (_e, root: string, name: string, lang: Lang) => engine.call('switchBranch', root, name, lang));
  ipcMain.handle('fetchBranches', (_e, root: string, lang: Lang) => engine.call('fetchBranches', root, lang));
  ipcMain.handle('catchUp', (_e, root: string, lang: Lang) => engine.call('catchUp', root, lang));
  ipcMain.handle('scanBranch', (_e, root: string, name: string, lang: Lang) => engine.call('scanBranch', root, name, lang));
}

function registerExports({ engine, window }: AppSession): void {
  const exportAs = (kind: 'json' | 'html') => async (_e: unknown, root: string, lang: Lang) => {
    const win = window();
    const options = {
      defaultPath: path.join(root, `autopsia-report.${kind}`),
      filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
    };
    const { canceled, filePath } = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options));
    return canceled || !filePath ? CANCELED : engine.call('exportReport', root, filePath, kind, lang);
  };
  ipcMain.handle('exportHtml', exportAs('html'));
  ipcMain.handle('exportJson', exportAs('json'));
}

function registerFiles({ engine, window, takePendingOpen, watch, useLanguage }: AppSession): void {
  ipcMain.handle('useLanguage', (_e, lang: Lang) => useLanguage(lang));
  ipcMain.handle('pickFolder', (_e, lang: Lang) => pickPath(window(), {
    title: lang === 'es' ? 'Abrir un proyecto' : 'Open a project',
    properties: ['openDirectory'],
  }));
  ipcMain.handle('openInEditor', (_e, root: string, file: string, line?: number) => openInEditor(root, file, line));
  ipcMain.handle('revealInFinder', (_e, target: string) => revealInFinder(target));
  ipcMain.handle('readSnippet', async (_e, root: string, file: string, line?: number, version?: string) => {
    if (!version) return readSnippet(root, file, line);
    const response = await engine.call('fileInVersion', root, version, file);
    return response.ok && response.value !== null ? snippetOf(response.value, line) : null;
  });
  ipcMain.handle('takePendingOpen', () => takePendingOpen());
  ipcMain.handle('watch', (_e, root: string | null) => watch(root));
}

function registerRecents(): void {
  ipcMain.handle('recents', () => listRecents());
  ipcMain.handle('forgetRecent', (_e, root: string) => forgetRecent(root));
  ipcMain.handle('setAutoCheck', (_e, root: string, isOn: boolean) => setAutoCheck(root, isOn));
  ipcMain.handle('renameRecent', (_e, root: string, name: string) => renameRecent(root, name));
  ipcMain.handle('rememberStatus', (_e, root: string, status: ProjectStatus, newCount?: number) => setRecentStatus(root, status, newCount));
}

export function registerIpc(session: AppSession): void {
  registerEngine(session);
  registerBranches(session);
  registerExports(session);
  registerFiles(session);
  registerRecents();
}
