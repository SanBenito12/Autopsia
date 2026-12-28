import { execFile } from 'child_process';

const MARK = '__AUTOPSIA_PATH__';
const TIMEOUT_MS = 5000;

/**
 * Una app abierta desde el Dock o el menú no hereda el PATH de la terminal, y
 * sin él no encuentra npm, pnpm ni node. Se lo pregunta a la terminal del usuario.
 */
function askShell(): Promise<string | undefined> {
  const shell = process.env.SHELL ?? '/bin/sh';
  return new Promise((resolve) => {
    execFile(shell, ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`], { timeout: TIMEOUT_MS }, (_error, stdout) => resolve(stdout.split(MARK)[1]));
  });
}

let pending: Promise<void> | undefined;

/** Añade al proceso las carpetas que solo conoce la terminal. Solo pregunta una vez. */
export function useUserPath(): Promise<void> {
  pending ??= askShell().then((found) => {
    const folders = [...(found ?? '').split(':'), ...(process.env.PATH ?? '').split(':')].filter(Boolean);
    process.env.PATH = [...new Set(folders)].join(':');
  });
  return pending;
}
