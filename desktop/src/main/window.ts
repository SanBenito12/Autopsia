import { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import * as path from 'path';
import { openExternal, showError } from './errors';

/** En macOS la barra lateral llega hasta arriba; en el resto manda el marco del sistema. */
const MAC_FRAME: BrowserWindowConstructorOptions = {
  titleBarStyle: 'hiddenInset',
  trafficLightPosition: { x: 18, y: 18 },
  vibrancy: 'sidebar',
  visualEffectState: 'followWindow',
  backgroundColor: '#00000000',
};
const NATIVE_FRAME: BrowserWindowConstructorOptions = {
  icon: path.join(__dirname, '../../build/icon.png'),
  backgroundColor: '#0c0b0c',
};

export function createWindow(onClosed: () => void): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    show: false,
    title: 'Autopsia',
    ...(process.platform === 'darwin' ? MAC_FRAME : NATIVE_FRAME),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', onClosed);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  const devServer = process.env.ELECTRON_RENDERER_URL;
  const loaded = devServer ? win.loadURL(devServer) : win.loadFile(path.join(__dirname, '../renderer/index.html'));
  loaded.catch(showError);
  return win;
}
