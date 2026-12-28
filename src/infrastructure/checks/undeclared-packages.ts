import * as fs from 'fs';
import { builtinModules } from 'module';
import * as path from 'path';
import { Dependency, FileNode } from '../../domain/types';
import { createManifestFinder, PackageManifest } from '../packages';
import { Fact } from './ast';

const BUILT_IN = new Set(builtinModules);
/** Un nombre que npm admitiría; `virtual:x`, `cloudflare:workers` o `$lib` los resuelve el empaquetador. */
const DATA_FILE = /^[^/]+\.(json|ya?ml|css|scss|svg|txt)$/i;
const NPM_NAME = /^(@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*$/;
/** Dónde se declaran los alias que TypeScript no conoce. */
const TOOL_CONFIG = /^(babel|vite|vitest|metro|webpack|rspack|rollup|next|astro|electron\.vite|jest|nuxt|svelte|rsbuild)\.config\.[cm]?[jt]s$|^\.babelrc(\.js)?$|^(import_map|[jt]sconfig(\.\w+)?|deno)\.jsonc?$/;
/** Aquí aparece también lo que llega a través de otro paquete. */
const LOCKFILE = /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/;

const packageOf = (specifier: string): string => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

/** De un tsconfig solo interesan los alias: `jsxImportSource` nombra un paquete que sí hay que instalar. */
const aliasesIn = (text: string): string => /"paths"\s*:\s*\{[^}]*\}/.exec(text)?.[0] ?? '';

/** Texto de los archivos de una carpeta que explican de dónde sale un módulo. */
const textFrom = (dir: string, wanted: RegExp): string => fs.readdirSync(dir).filter((name) => wanted.test(name)).map((name) => {
  const text = fs.readFileSync(path.join(dir, name), 'utf-8');
  return /^[jt]sconfig/.test(name) ? aliasesIn(text) : text;
}).join('\n');

/** Módulos que un framework trae consigo aunque no estén en la lista. */
const BUNDLED: [framework: string, modules: RegExp][] = [['expo', /^(@expo\/|expo-)/], ['next', /^(server|client)-only$/]];
const comesBundled = (name: string, manifests: PackageManifest[]): boolean =>
  BUNDLED.some(([framework, modules]) => modules.test(name) && manifests.some(({ dependencies }) => dependencies.has(framework)));

const isInside = (dir: string, name: string): boolean =>
  [name, path.join('@types', name)].some((folder) => fs.existsSync(path.join(dir, 'node_modules', folder)));

/** Como lo busca Node: en la carpeta y en todas las de arriba, donde un monorepo guarda lo común. */
function isInstalled(name: string, manifests: PackageManifest[]): boolean {
  for (let dir = manifests[0].dir; ; dir = path.dirname(dir)) {
    if (isInside(dir, name)) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

const hasModules = ({ dir }: PackageManifest): boolean => fs.existsSync(path.join(dir, 'node_modules'));

/** Herramientas que alguien corre a mano: si les falta algo, la app sigue funcionando. */
const SCRIPT = /(^|[\\/])(scripts?|tools?|bin|examples?|tmp|playground)[\\/]/i;

/**
 * Paquetes que el código importa y nadie instaló: típico cuando una IA se
 * inventa el nombre u olvida pedir la instalación. La app no llega a abrir.
 */
export function undeclaredPackageFacts(nodes: FileNode[], root: string, ambient: string): Map<string, Fact[]> {
  const manifestsOf = createManifestFinder(root);
  const texts = new Map<string, string>();
  const workspace = new Set(nodes.flatMap(({ path: file }) => manifestsOf(file).flatMap(({ name }) => name ?? [])));
  const read = (dir: string, wanted: RegExp): string => {
    const key = `${dir}:${wanted.source}`;
    const text = texts.get(key) ?? textFrom(dir, wanted);
    texts.set(key, text);
    return text;
  };
  /**
   * Un alias de las herramientas (`@components`) o un paquete que otro trae consigo.
   * Con todo instalado, el archivo de bloqueo no basta: pnpm no deja usar lo que traen los demás.
   */
  const isExplained = (name: string, manifests: PackageManifest[]): boolean => manifests.some(({ dir }) =>
    read(dir, TOOL_CONFIG).includes(name.split('/')[0]) || (!manifests.some(hasModules) && read(dir, LOCKFILE).includes(name)));
  /** Sin node_modules ni archivo de bloqueo no se sabe qué trae consigo cada paquete. */
  const hasEvidence = (manifests: PackageManifest[]): boolean => manifests.some((manifest) => hasModules(manifest) || read(manifest.dir, LOCKFILE) !== '');
  const isMissing = ({ specifier, external, typeOnly }: Dependency, manifests: PackageManifest[]): boolean => {
    const name = packageOf(specifier);
    if (!external || typeOnly || !NPM_NAME.test(name) || DATA_FILE.test(specifier) || BUILT_IN.has(name) || workspace.has(name)) return false;
    if (manifests.some(({ dependencies }) => dependencies.has(name) || dependencies.has(`@types/${name.replace('@', '').replace('/', '__')}`))) return false;
    if (isInstalled(name, manifests) || comesBundled(name, manifests)) return false;
    return !ambient.includes(`'${name}`) && !ambient.includes(`"${name}`) && !isExplained(name, manifests);
  };
  return new Map(nodes.flatMap(({ path: file, dependencies = [] }): [string, Fact[]][] => {
    const manifests = manifestsOf(file);
    // Sin ninguna dependencia declarada no hay lista con la que comparar.
    if (!manifests.some((manifest) => manifest.dependencies.size > 0)) return [];
    const facts = dependencies.filter((dependency) => isMissing(dependency, manifests))
      .map(({ specifier, line }): Fact => ({
        kind: SCRIPT.test(file) ? 'undeclared-in-script' : 'undeclared-package', line, params: { p0: packageOf(specifier) },
        confidence: hasEvidence(manifests) && !SCRIPT.test(file) ? 'confirmed' : 'probable',
      }));
    return facts.length > 0 ? [[file, facts]] : [];
  }));
}
