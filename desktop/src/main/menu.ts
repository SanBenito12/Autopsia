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
        item('Rescan', 'rescan', 'CmdOrCtrl+R'),
        item('Watch for Changes', 'toggle-watch', 'CmdOrCtrl+Shift+W'),
        separator,
        item('Export HTML Report…', 'export', 'CmdOrCtrl+E'),
        separator,
        { role: isMac ? 'close' : 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        item('Diagnosis', 'tab:findings', 'CmdOrCtrl+1'),
        item('X-ray', 'tab:graph', 'CmdOrCtrl+2'),
        item('Checkup', 'tab:doctor', 'CmdOrCtrl+3'),
        item('Configuration', 'tab:config', 'CmdOrCtrl+4'),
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
