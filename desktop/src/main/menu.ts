import { Menu, MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '../shared/types';
import { openExternal } from './errors';

const REPOSITORY = 'https://github.com/SanBenito12/Autopsia';
const GUIDE = 'https://sanbenito12.github.io/Autopsia/guide/';
const isMac = process.platform === 'darwin';

export function buildMenu(send: (command: MenuCommand) => void): void {
  const item = (label: string, command: MenuCommand, accelerator?: string): MenuItemConstructorOptions =>
    ({ label, accelerator, click: () => send(command) });
  const link = (label: string, url: string): MenuItemConstructorOptions => ({ label, click: () => openExternal(url) });
  const separator: MenuItemConstructorOptions = { type: 'separator' };

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        item('Open Project…', 'open', 'CmdOrCtrl+O'),
        item('Analyze Again', 'rescan', 'CmdOrCtrl+R'),
        item('Analyze on Save', 'toggle-watch', 'CmdOrCtrl+Shift+W'),
        separator,
        item('Save Web Report…', 'export', 'CmdOrCtrl+E'),
        separator,
        { role: isMac ? 'close' : 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        item('Summary', 'tab:summary', 'CmdOrCtrl+1'),
        item('Findings', 'tab:findings', 'CmdOrCtrl+2'),
        item('Release', 'tab:publish', 'CmdOrCtrl+3'),
        item('Map', 'tab:map', 'CmdOrCtrl+4'),
        item('Settings', 'tab:settings', 'CmdOrCtrl+,'),
        separator,
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
        separator,
        { role: 'reload', accelerator: 'CmdOrCtrl+Alt+R' },
        { role: 'toggleDevTools' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        item('Show Tour', 'tour'),
        separator,
        link('Documentation', GUIDE),
        link('Report an Issue', `${REPOSITORY}/issues`),
      ],
    },
  ]));
}
