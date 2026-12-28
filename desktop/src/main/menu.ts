import { Menu, MenuItemConstructorOptions } from 'electron';
import type { Lang, MenuCommand } from '../shared/types';
import { openExternal } from './errors';

const REPOSITORY = 'https://github.com/SanBenito12/Autopsia';
const GUIDE = 'https://sanbenito12.github.io/Autopsia/guide/';
const isMac = process.platform === 'darwin';

const EN = {
  file: 'File', open: 'Open Project…', rescan: 'Analyze Again', watch: 'Analyze on Save', save: 'Save Web Report…', close: 'Close Window', quit: 'Quit',
  edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', selectAll: 'Select All',
  view: 'View', summary: 'Summary', findings: 'Findings', release: 'Release', map: 'Map', settings: 'Settings',
  zoomIn: 'Zoom In', zoomOut: 'Zoom Out', resetZoom: 'Actual Size', reload: 'Reload', devTools: 'Developer Tools', fullScreen: 'Full Screen',
  window: 'Window', minimize: 'Minimize', zoom: 'Zoom', front: 'Bring All to Front',
  help: 'Help', tour: 'Show Tour', docs: 'Documentation', issue: 'Report an Issue',
};
const ES: typeof EN = {
  file: 'Archivo', open: 'Abrir proyecto…', rescan: 'Volver a analizar', watch: 'Analizar al guardar', save: 'Guardar reporte web…', close: 'Cerrar ventana', quit: 'Salir',
  edit: 'Edición', undo: 'Deshacer', redo: 'Rehacer', cut: 'Cortar', copy: 'Copiar', paste: 'Pegar', selectAll: 'Seleccionar todo',
  view: 'Ver', summary: 'Resumen', findings: 'Hallazgos', release: 'Publicar', map: 'Mapa', settings: 'Ajustes',
  zoomIn: 'Ampliar', zoomOut: 'Reducir', resetZoom: 'Tamaño normal', reload: 'Recargar', devTools: 'Herramientas de desarrollo', fullScreen: 'Pantalla completa',
  window: 'Ventana', minimize: 'Minimizar', zoom: 'Zoom', front: 'Traer todo al frente',
  help: 'Ayuda', tour: 'Ver recorrido', docs: 'Documentación', issue: 'Informar de un problema',
};

const separator: MenuItemConstructorOptions = { type: 'separator' };
type Labels = typeof EN;

const editMenu = (text: Labels): MenuItemConstructorOptions => ({
  label: text.edit,
  submenu: [
    { role: 'undo', label: text.undo }, { role: 'redo', label: text.redo }, separator,
    { role: 'cut', label: text.cut }, { role: 'copy', label: text.copy }, { role: 'paste', label: text.paste }, { role: 'selectAll', label: text.selectAll },
  ],
});

const windowMenu = (text: Labels): MenuItemConstructorOptions => ({
  label: text.window,
  role: 'window',
  submenu: [
    { role: 'minimize', label: text.minimize },
    ...(isMac ? [{ role: 'zoom', label: text.zoom } as const, separator, { role: 'front', label: text.front } as const] : [{ role: 'close', label: text.close } as const]),
  ],
});

/** El menú de la ventana, en el idioma elegido en la app. */
export function buildMenu(send: (command: MenuCommand) => void, lang: Lang): void {
  const text = lang === 'es' ? ES : EN;
  const item = (label: string, command: MenuCommand, accelerator?: string): MenuItemConstructorOptions =>
    ({ label, accelerator, click: () => send(command) });
  const link = (label: string, url: string): MenuItemConstructorOptions => ({ label, click: () => openExternal(url) });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' } as const] : []),
    {
      label: text.file,
      submenu: [
        item(text.open, 'open', 'CmdOrCtrl+O'),
        item(text.rescan, 'rescan', 'CmdOrCtrl+R'),
        item(text.watch, 'toggle-watch', 'CmdOrCtrl+Shift+W'),
        separator,
        item(text.save, 'export', 'CmdOrCtrl+E'),
        separator,
        isMac ? { role: 'close', label: text.close } : { role: 'quit', label: text.quit },
      ],
    },
    editMenu(text),
    {
      label: text.view,
      submenu: [
        item(text.summary, 'tab:summary', 'CmdOrCtrl+1'),
        item(text.findings, 'tab:findings', 'CmdOrCtrl+2'),
        item(text.release, 'tab:publish', 'CmdOrCtrl+3'),
        item(text.map, 'tab:map', 'CmdOrCtrl+4'),
        item(text.settings, 'tab:settings', 'CmdOrCtrl+,'),
        separator,
        { role: 'zoomIn', label: text.zoomIn },
        { role: 'zoomOut', label: text.zoomOut },
        { role: 'resetZoom', label: text.resetZoom },
        separator,
        { role: 'reload', label: text.reload, accelerator: 'CmdOrCtrl+Alt+R' },
        { role: 'toggleDevTools', label: text.devTools },
        { role: 'togglefullscreen', label: text.fullScreen },
      ],
    },
    windowMenu(text),
    {
      role: 'help',
      label: text.help,
      submenu: [
        item(text.tour, 'tour'),
        separator,
        link(text.docs, GUIDE),
        link(text.issue, `${REPOSITORY}/issues`),
      ],
    },
  ]));
}
