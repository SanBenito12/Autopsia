import { BrowserWindow, dialog, ipcMain, OpenDialogOptions } from 'electron';
import * as path from 'path';
import type { BranchPair, InitPreset, Lang, ProjectStatus } from '../shared/types';
import { EngineClient } from './engine-client';
import { openInEditor, readSnippet, revealInFinder } from './project-files';
import { forgetRecent, listRecents, renameRecent, setRecentStatus, touchRecent } from './recents';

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
  ipcMain.handle('ready', (_e, root: string, lang: Lang) => engine.call('ready', root, lang));
  ipcMain.handle('cancelReady', () => engine.cancelReady());
  ipcMain.handle('release', (_e, root: string, branches: BranchPair, lang: Lang) => engine.call('release', root, branches, lang));
  ipcMain.handle('source', (_e, root: string) => engine.call('source', root));
  ipcMain.handle('doctor', (_e, root: string, lang: Lang) => engine.call('doctor', root, lang));
  ipcMain.handle('initPreview', (_e, root: string, preset: InitPreset) => engine.call('initPreview', root, preset));
  ipcMain.handle('initWrite', (_e, root: string, preset: InitPreset, force: boolean) => engine.call('initWrite', root, preset, force));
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

function registerFiles({ window, takePendingOpen, watch, useLanguage }: AppSession): void {
  ipcMain.handle('useLanguage', (_e, lang: Lang) => useLanguage(lang));
  ipcMain.handle('pickFolder', (_e, lang: Lang) => pickPath(window(), {
    title: lang === 'es' ? 'Abrir un proyecto' : 'Open a project',
    properties: ['openDirectory'],
  }));
  ipcMain.handle('openInEditor', (_e, root: string, file: string, line?: number) => openInEditor(root, file, line));
  ipcMain.handle('revealInFinder', (_e, target: string) => revealInFinder(target));
  ipcMain.handle('readSnippet', (_e, root: string, file: string, line?: number) => readSnippet(root, file, line));
  ipcMain.handle('takePendingOpen', () => takePendingOpen());
  ipcMain.handle('watch', (_e, root: string | null) => watch(root));
}

function registerRecents(): void {
  ipcMain.handle('recents', () => listRecents());
  ipcMain.handle('forgetRecent', (_e, root: string) => forgetRecent(root));
  ipcMain.handle('renameRecent', (_e, root: string, name: string) => renameRecent(root, name));
  ipcMain.handle('rememberStatus', (_e, root: string, status: ProjectStatus, newCount?: number) => setRecentStatus(root, status, newCount));
}

export function registerIpc(session: AppSession): void {
  registerEngine(session);
  registerExports(session);
  registerFiles(session);
  registerRecents();
}
