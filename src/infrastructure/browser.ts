import { spawn } from 'child_process';

const OPENERS: Partial<Record<NodeJS.Platform, [string, string[]]>> = {
  darwin: ['open', []],
  win32: ['cmd', ['/c', 'start', '']],
};

/** Abre el archivo con el comando del SO (open / xdg-open / start), sin dependencias. */
export function openInBrowser(file: string, onError: () => void): void {
  const [command, args] = OPENERS[process.platform] ?? ['xdg-open', []];
  const child = spawn(command, [...args, file], { detached: true, stdio: 'ignore' });
  child.on('error', onError);
  child.unref();
}
