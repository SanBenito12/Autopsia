import * as fs from 'fs';
import * as path from 'path';
import { AutopsiaConfig, SourceInventory } from '../domain/types';
import { classifyFile } from '../domain/classifier';
import { ASTRO } from './astro';

const DEFAULT_IGNORE = [
  'node_modules', 'dist', 'build', 'coverage', '__tests__', '__mocks__', 'e2e',
  '*.test.ts', '*.test.tsx', '*.spec.ts', '*.spec.tsx', '*.stories.*',
  '.*', // .git, .github, .storybook…: herramientas, no la app
];

const TYPESCRIPT = /\.tsx?$/i;
const JAVASCRIPT = /\.([cm]?js|jsx|[cm]ts)$/i;
/** Componentes que el motor no sabe leer: se avisan, nunca se callan. */
const UNSUPPORTED = /\.(vue|svelte)$/i;
const DECLARATION = /\.d\.[cm]?ts$/i;
/** Archivos de test: no son arquitectura, pero se juzga si comprueban algo. */
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/i;
const TEST_IGNORE = ['node_modules', '.*'];
const JS_TEST = /\.(test|spec|stories)\.[cm]?[jt]sx?$/i;
/** Configuración de herramientas y bundles: no forman parte de la arquitectura. */
const JS_TOOLING = /(^|\/)(\.[^/]+|[^/]*\.config|[^/]*\.min|[^/]*\.bundle|(jest|vitest)[.-]setup|gulpfile|Gruntfile)\.[cm]?[jt]s$/i;
/** Carpetas con JavaScript generado o de terceros en proyectos web y móviles. */
const GENERATED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'android', 'ios', 'Pods', 'vendor', 'public',
  '.expo', '.next', '.nuxt', '.output', '.svelte-kit', '.yarn', 'web-build', 'storybook-static',
]);

function isIgnored(relPath: string, ignore: string[]): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  return ignore.some((rawPattern) => {
    const pattern = rawPattern.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
    if (!pattern.includes('/') && !pattern.includes('*')) return parts.includes(pattern);
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    if (!pattern.includes('/')) {
      const segmentRegex = new RegExp(`^${escaped}$`);
      return parts.some((part) => segmentRegex.test(part));
    }
    return new RegExp(`^${escaped}(?:/|$)`).test(normalized);
  });
}

export interface Inventory extends SourceInventory {
  typescript: string[];
  auxiliary: string[];
  reliable: boolean;
  astro: string[];
}

const TEXT = /\.([cm]?[jt]sx?|vue|svelte|astro)$/i;

/** Todo el código escrito a mano del proyecto, incluidos los tests y lo que la configuración ignora. */
export function projectTexts(root: string): string[] {
  const files: string[] = [];
  walk(root, ['node_modules', '.git'], { reliable: true }, (rel, generated) => {
    if (!generated && TEXT.test(rel) && !DECLARATION.test(rel)) files.push(rel);
  });
  return files;
}

/** Se conserva el alcance histórico de TS incluso en directorios excluidos solo para JS. */
function walk(root: string, ignore: string[], inventory: Pick<Inventory, 'reliable'>, visit: (file: string, generated: boolean) => void) {
  function descend(dir: string, generated: boolean): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
    } catch {
      inventory.reliable = false;
      return;
    }
    for (const entry of entries) {
      const rel = dir ? dir + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        if (!isIgnored(rel, ignore)) descend(rel, generated || GENERATED_DIRS.has(entry.name));
      } else if (entry.isFile()) visit(rel, generated);
    }
  }
  descend('', false);
}

/** Tests escritos a mano que la configuración no descarta. */
export function testFiles(root: string, config: AutopsiaConfig): string[] {
  const ignore = [...TEST_IGNORE, ...(config.ignore ?? [])];
  const files: string[] = [];
  walk(root, ignore, { reliable: true }, (rel, generated) => {
    if (!generated && TEST_FILE.test(rel) && !isIgnored(rel, ignore)) files.push(rel);
  });
  return files.sort();
}

/** En proyectos mixtos solo se incluye JavaScript clasificado. */
export function inventorySources(root: string, config: AutopsiaConfig): Inventory {
  const ignore = [...DEFAULT_IGNORE, ...(config.ignore ?? [])];
  const inventory: Inventory = {
    typescript: [], astro: [], javascript: [], skippedJavascript: [], unsupported: [], auxiliary: [], reliable: true,
  };
  let hasTypescript = false;
  walk(root, ignore, inventory, (rel, generated) => {
    if (DECLARATION.test(rel) || /(^|\/)package\.json$/.test(rel)) inventory.auxiliary.push(rel);
    else if (!isIgnored(rel, ignore)) {
      if (TYPESCRIPT.test(rel)) {
        inventory.typescript.push(rel);
        if (!generated && !JS_TOOLING.test(rel)) hasTypescript = true;
      } else if (!generated && ASTRO.test(rel)) inventory.astro.push(rel);
      else if (!generated && UNSUPPORTED.test(rel)) inventory.unsupported.push(rel);
      else if (!generated && JAVASCRIPT.test(rel) && !JS_TEST.test(rel) && !JS_TOOLING.test(rel)) inventory.javascript.push(rel);
    }
  });
  // Sin capas no hay forma de saber qué JavaScript es de la app: se revisa todo.
  if (hasTypescript && config.layers.length > 0) {
    inventory.javascript = inventory.javascript.filter(file => {
      if (classifyFile(file, config) !== null) return true;
      if (file.includes('/')) inventory.skippedJavascript.push(file);
      return false;
    });
  }
  return inventory;
}
