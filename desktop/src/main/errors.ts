import { dialog, shell } from 'electron';

/** Último recurso del proceso principal: sin esto, un fallo asíncrono pasaría inadvertido. */
export function showError(error: unknown): void {
  dialog.showErrorBox('Autopsia', error instanceof Error ? error.message : String(error));
}

export function openExternal(url: string): void {
  shell.openExternal(url).catch(showError);
}
