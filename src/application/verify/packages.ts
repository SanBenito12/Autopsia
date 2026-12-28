import * as path from 'path';
import { Command, ProjectFolder } from '../ports';
import { readJson } from '../project-files';

export interface Manifest {
  packageManager?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export const MANAGERS = ['npm', 'yarn', 'pnpm', 'bun'];
const LOCKFILES: Record<string, string> = { 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun' };

export const readManifest = (project: ProjectFolder): Manifest =>
  project.exists('package.json') ? readJson(project, 'package.json') as Manifest : {};

export const allDependencies = ({ dependencies, devDependencies }: Manifest): Record<string, string> => ({ ...dependencies, ...devDependencies });

/** Carpetas donde Node busca un paquete: la del proyecto y todas las de arriba, donde un monorepo guarda lo común. */
function foldersAbove(root: string): string[] {
  const parent = path.dirname(root);
  return parent === root ? [root] : [root, ...foldersAbove(parent)];
}

const installedPath = (project: ProjectFolder, target: string): string | undefined =>
  foldersAbove(path.resolve(project.root)).map((folder) => path.join(folder, 'node_modules', target)).find((file) => project.exists(file));

export const isInstalled = (project: ProjectFolder, name: string): boolean => installedPath(project, name) !== undefined;

/** Lo que el proyecto declara y no está instalado en este equipo. */
export const missingPackages = (project: ProjectFolder): string[] =>
  Object.keys(allDependencies(readManifest(project))).filter((name) => !isInstalled(project, name));

/** El archivo de bloqueo puede estar en la raíz del monorepo. */
const lockfileOf = (project: ProjectFolder): string | undefined =>
  foldersAbove(path.resolve(project.root)).flatMap((folder) => Object.keys(LOCKFILES).filter((name) => project.exists(path.join(folder, name)))).at(0);

export function packageManager(project: ProjectFolder, manifest: Manifest): string {
  const declared = manifest.packageManager?.split('@')[0] ?? '';
  if (MANAGERS.includes(declared)) return declared;
  if (project.exists('package-lock.json')) return 'npm';
  const lockfile = lockfileOf(project);
  return lockfile ? LOCKFILES[lockfile] : 'npm';
}

/** Instala exactamente lo que dice el archivo de bloqueo, sin cambiarlo. */
export function installCommand(project: ProjectFolder): Command {
  const manager = packageManager(project, readManifest(project));
  const isModernYarn = manager === 'yarn' && project.exists('.yarnrc.yml');
  const hasLock = manager === 'npm' ? project.exists('package-lock.json') : lockfileOf(project) !== undefined;
  const exact = manager === 'npm' ? ['ci'] : ['install', isModernYarn ? '--immutable' : '--frozen-lockfile'];
  const args = hasLock ? exact : ['install'];
  return { label: [manager, ...args].join(' '), program: manager, args };
}

/** Herramienta instalada, ejecutada con Node sin pasar por el gestor. */
export function localTool(project: ProjectFolder, script: string, label: string, args: string[]): Command[] {
  const file = installedPath(project, script);
  return file ? [{ label, program: 'node', args: [file, ...args] }] : [];
}

/** Cómo llama cada gestor a una herramienta instalada en el proyecto: así se puede copiar la orden. */
const RUNNERS: Record<string, string> = { npm: 'npx', pnpm: 'pnpm exec', yarn: 'yarn', bun: 'bunx' };

export const prismaGenerate = (project: ProjectFolder): Command | undefined =>
  localTool(project, 'prisma/build/index.js', `${RUNNERS[packageManager(project, readManifest(project))]} prisma generate`, ['generate'])[0];

const SCHEMAS = ['prisma/schema.prisma', 'schema.prisma'];

/** Carpeta donde Prisma deja su cliente, si el proyecto eligió una. */
export function prismaOutput(project: ProjectFolder): string | undefined {
  const schema = SCHEMAS.find((file) => project.isFile(file));
  const output = schema && /generator\s+\w+\s*\{[^}]*\boutput\s*=\s*"([^"]+)"/.exec(project.readText(schema))?.[1];
  return output ? path.resolve(project.root, path.dirname(schema), output) : undefined;
}
