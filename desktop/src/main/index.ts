import { app, BrowserWindow, nativeTheme } from 'electron';
import * as path from 'path';
import { startWatcher } from '@core/api';
import { EngineClient } from './engine-client';
import { showError } from './errors';
import { registerIpc } from './ipc';
import { buildMenu } from './menu';
import { isDirectory } from './project-files';
import { createWindow } from './window';
import type { Lang } from '../shared/types';

let win: BrowserWindow | null = null;
const engine = new EngineClient((event) => win?.webContents.send('engine:event', event));
let watcher: { close: () => void } | null = null;
// Carpeta pedida por argumento o al soltarla en el icono del Dock
let pendingOpen: string | null =
  process.argv.slice(1).reverse().find((arg) => !arg.startsWith('-') && arg !== '.' && isDirectory(arg)) ?? null;

/** El renderer la pide al montar: antes no hay nadie escuchando 'open-path'. */
function takePendingOpen(): string | null {
  const target = pendingOpen && path.resolve(pendingOpen);
  pendingOpen = null;
  return target;
}

/** Vigila una sola carpeta; null deja de vigilar. */
function watch(root: string | null): void {
  watcher?.close();
  if (!root) engine.clearSession();
  watcher = root ? startWatcher({
    root,
    onChange(file, { full }) {
      if (full) engine.clearSession();
      win?.webContents.send('watch:change', file, root);
    },
  }) : null;
}

function openWindow(): void {
  win = createWindow(() => {
    win = null;
    watch(null);
  });
}

app.setName('Autopsia');
app.on('open-file', (event, target) => {
  event.preventDefault();
  if (!isDirectory(target)) return;
  pendingOpen = target;
  if (app.isReady() && !win) openWindow();
  else if (win && !win.webContents.isLoading()) win.webContents.send('open-path', takePendingOpen());
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => {
  watch(null);
  engine.dispose();
});

const useLanguage = (lang: Lang): void => buildMenu((command) => win?.webContents.send('menu', command), lang);

app.whenReady().then(() => {
  nativeTheme.themeSource = 'system';
  // Empaquetada, el icono viene del .icns; en desarrollo el Dock mostraría el de Electron
  if (!app.isPackaged) app.dock?.setIcon(path.join(__dirname, '../../build/icon.png'));
  useLanguage(app.getLocale().startsWith('es') ? 'es' : 'en');
  registerIpc({ engine, window: () => win, takePendingOpen, watch, useLanguage });
  openWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
}).catch(showError);
