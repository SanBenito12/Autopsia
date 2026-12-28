import * as path from 'path';
import { Command, ProjectFolder } from '../ports';
import { readJson } from '../project-files';

export interface ToolOptions {
  tsconfig?: string;
}

/** Herramientas propias del proyecto; vacío cuando no se encontró ninguna. */
export interface ProjectTools {
  usesTypescript: boolean;
  /** Sin linter instalado no hay nada que ejecutar: no es una comprobación pendiente. */
  usesLinter: boolean;
  types: Command[];
  lint: Command[];
  tests: Command[];
}

interface Manifest {
  packageManager?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const TYPE_SCRIPTS = ['typecheck', 'type-check', 'check-types', 'check:types', 'types:check', 'tsc'];
const FLOW_SCRIPTS = ['test:e2e', 'e2e', 'e2e:ci'];
const FLOW_FOLDERS = ['.maestro', 'maestro'];
const LINT_SCRIPTS = ['lint:check', 'lint:ci', 'lint'];
const TEST_SCRIPTS = ['test:ci', 'test'];
const LINTERS = ['eslint', '@biomejs/biome', 'oxlint', 'xo', 'standard'];

/** Verificar no debe reescribir el código de nadie, quedarse esperando ni dar por bueno un test que no existe. */
const UNSAFE_SCRIPTS = [/--(fix|write|apply)\b/, /--watch(All)?\b(?!=false)/, /no test specified/i];
/** `tsc` sin `-b` ni `-p`: con un tsconfig de solo references no mira ningún archivo. */
const PLAIN_TSC = /^\s*tsc(\s+--noEmit)?\s*$/;

const MANAGERS = ['npm', 'yarn', 'pnpm', 'bun'];
const LOCKFILES: Record<string, string> = { 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun' };

function packageManager(project: ProjectFolder, manifest: Manifest): string {
  const declared = manifest.packageManager?.split('@')[0] ?? '';
  if (MANAGERS.includes(declared)) return declared;
  const lockfile = Object.keys(LOCKFILES).find((name) => project.exists(name));
  return lockfile ? LOCKFILES[lockfile] : 'npm';
}

function findScript(manifest: Manifest, names: string[]): string | undefined {
  return names.find((name) => {
    const body = manifest.scripts?.[name];
    return !!body && !UNSAFE_SCRIPTS.some((pattern) => pattern.test(body));
  });
}

/** Script con el que el proyecto ejecuta sus tests. */
export interface TestScript {
  body: string;
  command: Command;
}

const readManifest = (project: ProjectFolder): Manifest =>
  project.exists('package.json') ? readJson(project, 'package.json') as Manifest : {};

function runScript(project: ProjectFolder, manifest: Manifest, names: string[]): Command[] {
  const name = findScript(manifest, names);
  if (!name) return [];
  const manager = packageManager(project, manifest);
  return [{ label: `${manager} run ${name}`, program: manager, args: ['run', name] }];
}

/** Herramienta instalada en el propio proyecto, ejecutada con Node sin pasar por el gestor. */
function localTool(project: ProjectFolder, script: string, label: string, args: string[]): Command[] {
  const file = path.join(project.root, 'node_modules', script);
  return project.exists(file) ? [{ label, program: 'node', args: [file, ...args] }] : [];
}

/**
 * Un tsconfig que solo tiene `references` (plantilla de Vite) no comprueba
 * ningún archivo con `tsc --noEmit`: hay que comprobar cada proyecto.
 */
function tsconfigTargets(project: ProjectFolder, explicit?: string): { targets: string[]; isSolution: boolean } {
  if (explicit) return { targets: [path.resolve(explicit)], isSolution: false };
  if (!project.exists('tsconfig.json')) return { targets: [], isSolution: false };
  const text = project.readText('tsconfig.json');
  const hasOwnFiles = !/"files"\s*:\s*\[\s*\]/.test(text);
  const references = [...text.matchAll(/"path"\s*:\s*"([^"]+)"/g)].map((match) => path.resolve(project.root, match[1]));
  if (hasOwnFiles || references.length === 0) return { targets: [path.join(project.root, 'tsconfig.json')], isSolution: false };
  return { targets: references, isSolution: true };
}

export interface ReleaseTools {
  /** Compila lo que se publica */
  build: Command[];
  /** Recorre la app como lo haría una persona */
  flows: Command[];
  /** Una API en TypeScript puede ejecutarse sin compilar; una app con pantallas, no. */
  needsBuild: boolean;
  /** Una API no tiene pantallas que recorrer. */
  hasScreens: boolean;
  /** Hay versión de iOS, que solo se puede compilar en una Mac */
  hasIos: boolean;
}

const SCREEN_PACKAGES = ['react-native', 'expo', 'next', 'react-dom', 'vue', 'svelte', 'astro'];

const allDependencies = ({ dependencies, devDependencies }: Manifest): Record<string, string> => ({ ...dependencies, ...devDependencies });

function releaseBuild(project: ProjectFolder, manifest: Manifest): Command[] {
  const gradle = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
  if (project.isFile('android/gradlew')) return [{ label: 'gradlew assembleRelease', program: gradle, args: ['assembleRelease'], folder: 'android' }];
  return runScript(project, manifest, ['build']);
}

export function findReleaseTools(project: ProjectFolder): ReleaseTools {
  const manifest = readManifest(project);
  const maestro = FLOW_FOLDERS.find((folder) => project.isDirectory(folder));
  const script = runScript(project, manifest, FLOW_SCRIPTS);
  const hasScreens = SCREEN_PACKAGES.some((name) => name in allDependencies(manifest));
  return {
    build: releaseBuild(project, manifest),
    flows: script.length > 0 || !maestro ? script : [{ label: `maestro test ${maestro}`, program: 'maestro', args: ['test', maestro] }],
    needsBuild: hasScreens || '@nestjs/core' in allDependencies(manifest),
    hasScreens,
    hasIos: project.isDirectory('ios') || 'expo' in allDependencies(manifest),
  };
}

export function findTestScript(project: ProjectFolder): TestScript | undefined {
  const manifest = readManifest(project);
  const [command] = runScript(project, manifest, TEST_SCRIPTS);
  const body = manifest.scripts?.[findScript(manifest, TEST_SCRIPTS) ?? ''];
  return command && body ? { body, command } : undefined;
}

export function findProjectTools(project: ProjectFolder, { tsconfig }: ToolOptions): ProjectTools {
  const manifest = readManifest(project);
  const { targets, isSolution } = tsconfigTargets(project, tsconfig);

  const typeScript = findScript(manifest, TYPE_SCRIPTS);
  const isBlind = isSolution && PLAIN_TSC.test(manifest.scripts?.[typeScript ?? ''] ?? '');
  const compile = targets.flatMap((target) => localTool(project, 'typescript/bin/tsc', 'tsc --noEmit', ['--noEmit', '-p', target]));

  const lint = runScript(project, manifest, LINT_SCRIPTS);
  // Si el script de lint reescribe archivos, se usa ESLint directamente en modo lectura.
  const hasUnsafeLint = lint.length === 0 && LINT_SCRIPTS.some((name) => manifest.scripts?.[name]);
  return {
    usesTypescript: targets.length > 0,
    usesLinter: lint.length > 0 || hasUnsafeLint || LINTERS.some((name) => name in allDependencies(manifest)),
    types: typeScript && !tsconfig && !isBlind ? runScript(project, manifest, TYPE_SCRIPTS) : compile,
    lint: lint.length > 0 ? lint : [
      ...localTool(project, 'eslint/bin/eslint.js', 'eslint .', ['.']),
      ...localTool(project, '@biomejs/biome/bin/biome', 'biome ci .', ['ci', '.']),
    ].slice(0, 1),
    tests: runScript(project, manifest, TEST_SCRIPTS),
  };
}
