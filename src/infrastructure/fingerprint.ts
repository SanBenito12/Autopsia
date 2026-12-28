import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { BASELINE_FILE } from '../domain/baseline';
import { projectTexts } from './source-files';

/** Archivos sueltos de la raíz que cambian el resultado: dependencias, scripts y configuración. */
const SETTINGS = /\.(json|ya?ml|toml|lock|lockb)$/i;

function settingsOf(root: string): string[] {
  return fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isFile() && SETTINGS.test(entry.name)).map(({ name }) => name);
}

function digest(root: string, files: string[]): string {
  const hash = createHash('sha256');
  for (const file of [...files].sort()) {
    hash.update(`${file}\0`);
    // Un archivo borrado mientras se lee ya hace distinto el resumen
    hash.update(fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file)) : '');
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * Resume el contenido del proyecto: si dos resúmenes coinciden, es el mismo aunque cambien las fechas.
 * Lo aceptado va aparte, detrás de un punto (ver `isSameCode`).
 */
export function fingerprintOf(root: string): string {
  const files = [...settingsOf(root), ...projectTexts(root)].filter((file) => file !== BASELINE_FILE);
  return `${digest(root, files)}.${digest(root, [BASELINE_FILE])}`;
}
