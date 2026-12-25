import * as fs from 'fs';
import * as path from 'path';
import { AutopsiaConfig, Platform } from '../domain/types';

export interface RuntimeContext {
  /** undefined: no se pudo saber; se aplican todas las comprobaciones. */
  platform?: Platform;
  /** false solo cuando el proyecto declara otro framework (Vue, Svelte, Angular, Solid). */
  react: boolean;
}

const WEB_PACKAGES = ['react-dom', 'next', 'vue', 'nuxt', 'svelte', '@angular/core', 'solid-js', 'preact', 'astro', 'gatsby', 'lit'];
const OTHER_FRAMEWORKS = ['vue', 'svelte', '@angular/core', 'solid-js', 'lit'];

function readDependencies(dir: string): Set<string> | null {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return new Set(Object.keys({ ...raw?.dependencies, ...raw?.devDependencies, ...raw?.peerDependencies }));
  } catch {
    return null; // package.json malformado: se trata como si no existiera
  }
}

function contextFrom(dependencies: Set<string>): RuntimeContext {
  const has = (names: string[]) => names.some((name) => dependencies.has(name));
  const hasReact = dependencies.has('react');
  const react = hasReact || dependencies.has('preact') || !has(OTHER_FRAMEWORKS);
  if (has(['react-native', 'expo'])) return { platform: 'react-native', react: true };
  if (has(WEB_PACKAGES)) return { platform: 'web', react };
  // Una librería con solo "react" puede ser web o nativa: no se asume.
  return hasReact ? { react: true } : { platform: 'node', react: true };
}

const parentOf = (target: string): string => target.slice(0, Math.max(0, target.lastIndexOf('/')));

/**
 * Plataforma de cada archivo según el package.json más cercano, para que un
 * monorepo con app móvil y web reciba en cada paquete las reglas que le tocan.
 */
export function createPlatformResolver(root: string, config: AutopsiaConfig): (relPath: string) => RuntimeContext {
  const cache = new Map<string, RuntimeContext>();
  const lookUp = (dir: string): RuntimeContext => {
    const dependencies = readDependencies(path.join(root, dir));
    if (dependencies && dependencies.size > 0) return contextFrom(dependencies);
    if (dir !== '') return resolveDir(parentOf(dir));
    // `autopsia scan src/`: el package.json está un nivel arriba.
    const parent = dependencies ? null : readDependencies(path.dirname(root));
    return parent && parent.size > 0 ? contextFrom(parent) : { react: true };
  };
  const resolveDir = (dir: string): RuntimeContext => {
    const context = cache.get(dir) ?? lookUp(dir);
    cache.set(dir, context);
    return context;
  };

  return (relPath) => {
    const context = resolveDir(parentOf(relPath.replace(/\\/g, '/')));
    return config.platform ? { ...context, platform: config.platform } : context;
  };
}
