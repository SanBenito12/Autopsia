import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { AutopsiaApi, EngineEvent, MenuCommand } from '../shared/types';

const invoke = (channel: string) => (...args: unknown[]) => ipcRenderer.invoke(channel, ...args);

const api: AutopsiaApi = {
  platform: process.platform,
  useLanguage: invoke('useLanguage') as AutopsiaApi['useLanguage'],
  pickFolder: invoke('pickFolder') as AutopsiaApi['pickFolder'],
  scan: invoke('scan') as AutopsiaApi['scan'],
  ready: invoke('ready') as AutopsiaApi['ready'],
  cancelReady: invoke('cancelReady') as AutopsiaApi['cancelReady'],
  release: invoke('release') as AutopsiaApi['release'],
  savedCheck: invoke('savedCheck') as AutopsiaApi['savedCheck'],
  applyRemedy: invoke('applyRemedy') as AutopsiaApi['applyRemedy'],
  setAutoCheck: invoke('setAutoCheck') as AutopsiaApi['setAutoCheck'],
  fingerprint: invoke('fingerprint') as AutopsiaApi['fingerprint'],
  branches: invoke('branches') as AutopsiaApi['branches'],
  switchBranch: invoke('switchBranch') as AutopsiaApi['switchBranch'],
  fetchBranches: invoke('fetchBranches') as AutopsiaApi['fetchBranches'],
  catchUp: invoke('catchUp') as AutopsiaApi['catchUp'],
  scanBranch: invoke('scanBranch') as AutopsiaApi['scanBranch'],
  doctor: invoke('doctor') as AutopsiaApi['doctor'],
  initPreview: invoke('initPreview') as AutopsiaApi['initPreview'],
  initWrite: invoke('initWrite') as AutopsiaApi['initWrite'],
  setAccepted: invoke('setAccepted') as AutopsiaApi['setAccepted'],
  updateBaseline: invoke('updateBaseline') as AutopsiaApi['updateBaseline'],
  compare: invoke('compare') as AutopsiaApi['compare'],
  exportJson: invoke('exportJson') as AutopsiaApi['exportJson'],
  exportHtml: invoke('exportHtml') as AutopsiaApi['exportHtml'],
  openInEditor: invoke('openInEditor') as AutopsiaApi['openInEditor'],
  revealInFinder: invoke('revealInFinder') as AutopsiaApi['revealInFinder'],
  readSnippet: invoke('readSnippet') as AutopsiaApi['readSnippet'],
  takePendingOpen: invoke('takePendingOpen') as AutopsiaApi['takePendingOpen'],
  recents: invoke('recents') as AutopsiaApi['recents'],
  forgetRecent: invoke('forgetRecent') as AutopsiaApi['forgetRecent'],
  renameRecent: invoke('renameRecent') as AutopsiaApi['renameRecent'],
  rememberStatus: invoke('rememberStatus') as AutopsiaApi['rememberStatus'],
  watch: invoke('watch') as AutopsiaApi['watch'],
  onWatchChange(listener) {
    const handler = (_e: unknown, file: string, root: string) => listener(file, root);
    ipcRenderer.on('watch:change', handler);
    return () => ipcRenderer.removeListener('watch:change', handler);
  },
  onEngineEvent(listener) {
    const handler = (_e: unknown, event: EngineEvent) => listener(event);
    ipcRenderer.on('engine:event', handler);
    return () => ipcRenderer.removeListener('engine:event', handler);
  },
  onMenu(listener) {
    const handler = (_e: unknown, command: MenuCommand) => listener(command);
    ipcRenderer.on('menu', handler);
    return () => ipcRenderer.removeListener('menu', handler);
  },
  onOpenPath(listener) {
    const handler = (_e: unknown, root: string) => listener(root);
    ipcRenderer.on('open-path', handler);
    return () => ipcRenderer.removeListener('open-path', handler);
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('autopsia', api);
