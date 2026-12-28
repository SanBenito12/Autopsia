import { app, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type { CodeSnippet } from '../shared/types';

/** Líneas que se enseñan antes y después del hallazgo. */
const CONTEXT_LINES = 5;
const EDITOR_SCHEMES = ['cursor', 'vscode'];

export const isDirectory = (target: string): boolean => fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Un `startsWith` daría por buena la carpeta hermana "/app-secreta" al pedir "/app". */
function isInside(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), target);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function readSnippet(root: string, file: string, line?: number): CodeSnippet | null {
  const target = path.resolve(root, file);
  if (!isInside(root, target) || !fs.statSync(target, { throwIfNoEntry: false })?.isFile()) return null;
  return snippetOf(fs.readFileSync(target, 'utf-8'), line);
}

export function snippetOf(text: string, line = 1): CodeSnippet {
  const lines = text.split(/\r?\n/);
  const active = Math.max(1, Math.min(lines.length, line));
  const first = Math.max(1, active - CONTEXT_LINES);
  return {
    lines: lines.slice(first - 1, active + CONTEXT_LINES).map((text, i) => ({ num: first + i, text, active: first + i === active })),
  };
}

/** Abre en Cursor o VS Code si están instalados; si no, con la app predeterminada. */
export async function openInEditor(root: string, file: string, line?: number): Promise<void> {
  const target = path.resolve(root, file);
  const scheme = EDITOR_SCHEMES.find((name) => app.getApplicationNameForProtocol(`${name}://`));
  if (scheme) await shell.openExternal(`${scheme}://file${target}${line ? `:${line}` : ''}`);
  else await shell.openPath(target);
}

export function revealInFinder(target: string): void {
  if (fs.existsSync(target)) shell.showItemInFolder(target);
}
