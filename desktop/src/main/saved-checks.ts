import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type { ReadyView } from '../shared/types';

type Saved = Record<string, ReadyView>;

/** Los resultados se quedan en este equipo, fuera del proyecto: así al volver a abrirlo no hay que repetirlos. */
const file = () => path.join(app.getPath('userData'), 'checks.json');

function readAll(): Saved {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf-8')) as Saved;
  } catch {
    return {}; // sin archivo, o a medio escribir: se vuelve a comprobar
  }
}

function writeAll(saved: Saved): void {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(saved));
}

export const savedCheck = (root: string): ReadyView | null => readAll()[root] ?? null;

/** Solo se guarda lo que vale para un código concreto. */
export function saveCheck(root: string, view: ReadyView): void {
  if (view.fingerprint && view.state) writeAll({ ...readAll(), [root]: view });
}

export function forgetCheck(root: string): void {
  const { [root]: gone, ...rest } = readAll();
  if (gone) writeAll(rest);
}
