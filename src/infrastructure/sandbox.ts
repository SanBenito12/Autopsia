import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Sandbox } from '../application/ports';

/** Se puede regenerar y pesa: la copia no lo necesita. */
const NOT_COPIED = new Set(['.git', '.next', '.nuxt', '.expo', '.turbo', '.cache', '.gradle', '.svelte-kit', 'coverage', 'Pods', 'DerivedData']);
/** Vite y otras herramientas escriben aquí: enlazarlo tocaría el proyecto original. */
const CACHES = new Set(['.vite', '.vite-temp', '.vitest', '.cache']);

const isInside = (folder: string, target: string): boolean => {
  const relative = path.relative(folder, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

function hasWorkspaces(folder: string): boolean {
  if (fs.existsSync(path.join(folder, 'pnpm-workspace.yaml'))) return true;
  const manifest = path.join(folder, 'package.json');
  return fs.existsSync(manifest) && /"workspaces"\s*:/.test(fs.readFileSync(manifest, 'utf-8'));
}

/** En un monorepo los tests necesitan los paquetes vecinos: se copia desde la raíz. */
function workspaceOf(root: string): string {
  let found = root;
  for (let folder = root; folder !== os.homedir() && folder !== path.dirname(folder); folder = path.dirname(folder)) {
    if (hasWorkspaces(folder)) found = folder;
    if (fs.existsSync(path.join(folder, '.git'))) break;
  }
  return found;
}

function createCopy(source: string, copy: string): void {
  /** Un enlace a otro paquete del proyecto debe llevar a su copia, no al original. */
  function link(from: string, to: string): void {
    if (!fs.existsSync(from)) return;
    const real = fs.realpathSync(from);
    const relative = path.relative(source, real);
    const isOwn = isInside(source, real) && !relative.split(path.sep).includes('node_modules');
    fs.symlinkSync(isOwn ? path.join(copy, relative) : real, to, fs.statSync(from).isDirectory() ? 'junction' : 'file');
  }

  /** Una carpeta nueva con enlaces: instalar de nuevo tardaría, y compartirla dejaría escribir en ella. */
  function linkModules(from: string, to: string): void {
    fs.mkdirSync(to);
    for (const name of fs.readdirSync(from).filter((entry) => !CACHES.has(entry))) {
      const isScope = name.startsWith('@') && !fs.lstatSync(path.join(from, name)).isSymbolicLink();
      if (isScope) linkModules(path.join(from, name), path.join(to, name));
      else link(path.join(from, name), path.join(to, name));
    }
  }

  function copyFolder(from: string, to: string): void {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const [origin, target] = [path.join(from, entry.name), path.join(to, entry.name)];
      if (NOT_COPIED.has(entry.name)) continue;
      if (entry.isSymbolicLink()) link(origin, target);
      else if (entry.isDirectory()) (entry.name === 'node_modules' ? linkModules : copyFolder)(origin, target);
      else if (entry.isFile()) fs.copyFileSync(origin, target, fs.constants.COPYFILE_FICLONE);
    }
  }
  copyFolder(source, copy);
}

/** Copia desechable del proyecto. Se borra al cerrarla o si el proceso termina antes. */
export function openSandbox(project: string): Sandbox {
  const root = fs.realpathSync(project);
  const workspace = workspaceOf(root);
  const holder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-tests-')));
  const close = () => {
    process.removeListener('exit', close);
    // Los enlaces se quitan sin seguirlos: el proyecto original no se toca.
    fs.rmSync(holder, { recursive: true, force: true });
  };
  process.once('exit', close);
  const copy = path.join(holder, path.basename(workspace));
  try {
    createCopy(workspace, copy);
  } catch (error) {
    close();
    throw error;
  }
  return { root: path.join(copy, path.relative(workspace, root)), close };
}
