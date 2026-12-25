import * as fs from 'fs';
import * as path from 'path';
import { AutopsiaConfig } from './types';
import { classifyFile } from './classifier';

export const DEFAULT_IGNORE = [
  'node_modules', 'dist', 'build', '.git', 'coverage', '__tests__', '__mocks__',
  '*.test.ts', '*.test.tsx', '*.spec.ts', '*.spec.tsx',
];

const TYPESCRIPT = /\.tsx?$/i;
const JAVASCRIPT = /\.([cm]?js|jsx|[cm]ts)$/i;
/** Componentes que el motor no sabe leer: se avisan, nunca se callan. */
const UNSUPPORTED = /\.(vue|svelte|astro)$/i;
const DECLARATION = /\.d\.[cm]?ts$/i;
const JS_TEST = /\.(test|spec|stories)\.[cm]?[jt]sx?$/i;
/** Configuración de herramientas y bundles: no forman parte de la arquitectura. */
const JS_TOOLING = /(^|\/)(\.[^/]+|[^/]*\.config|[^/]*\.min|[^/]*\.bundle|(jest|vitest)[.-]setup|gulpfile|Gruntfile)\.[cm]?[jt]s$/i;
/** Carpetas con JavaScript generado o de terceros en proyectos web y móviles. */
const GENERATED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'android', 'ios', 'Pods', 'vendor', 'public',
  '.expo', '.next', '.nuxt', '.output', '.svelte-kit', '.yarn', 'web-build', 'storybook-static',
]);

export function isIgnored(relPath: string, ignore: string[]): boolean {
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

export interface SourceInventory {
  /** Archivos JavaScript (y .mts/.cts) que se analizan junto a los .ts/.tsx */
  javascript: string[];
  /** JavaScript fuera de toda capa: no se evalúa y se avisa. */
  skippedJavascript: string[];
  /** Componentes .vue, .svelte o .astro: el motor no los interpreta. */
  unsupported: string[];
}

function walk(root: string, visit: (rel: string) => void, dir = ''): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
  } catch {
    return; // carpeta sin permisos: no hay nada que inventariar
  }
  for (const entry of entries) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!GENERATED_DIRS.has(entry.name)) walk(root, visit, rel);
    } else if (entry.isFile()) visit(rel);
  }
}

/**
 * Qué archivos además de .ts/.tsx entran al análisis. En un proyecto con
 * TypeScript, el JavaScript suelto (scripts, entradas) no rompe la cobertura
 * estricta: solo se evalúa si pertenece a una capa. En un proyecto sin
 * TypeScript, todo el JavaScript cuenta.
 */
export function inventorySources(root: string, config: AutopsiaConfig): SourceInventory {
  const ignore = [...DEFAULT_IGNORE, ...(config.ignore ?? [])];
  const candidates: string[] = [];
  const unsupported: string[] = [];
  let hasTypescript = false;
  walk(root, (rel) => {
    if (DECLARATION.test(rel) || isIgnored(rel, ignore)) return;
    if (TYPESCRIPT.test(rel)) hasTypescript = hasTypescript || !JS_TOOLING.test(rel);
    else if (UNSUPPORTED.test(rel)) unsupported.push(rel);
    else if (JAVASCRIPT.test(rel) && !JS_TEST.test(rel) && !JS_TOOLING.test(rel)) candidates.push(rel);
  });
  if (!hasTypescript) return { javascript: candidates, skippedJavascript: [], unsupported };

  const isClassified = (rel: string) => classifyFile(rel, config) !== null;
  return {
    javascript: candidates.filter(isClassified),
    // index.js o App.js en la raíz son puntos de entrada, no código escondido.
    skippedJavascript: candidates.filter((rel) => !isClassified(rel) && rel.includes('/')),
    unsupported,
  };
}
