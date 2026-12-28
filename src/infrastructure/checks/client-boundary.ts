import { builtinModules } from 'module';
import { Node, SourceFile, SyntaxKind } from 'ts-morph';
import { FileNode } from '../../domain/types';
import { AstroPage } from '../astro';
import { createManifestFinder } from '../packages';
import { Fact, factAt, nodesOf } from './ast';
import { hasDirective } from './directives';

interface Source {
  path: string;
  source: SourceFile;
  node: FileNode;
  astro?: AstroPage;
}

const BUILT_IN = new Set(builtinModules);
/** Solo funcionan en el servidor: en el navegador fallan o dejan a la vista cómo se llega a los datos. */
const SERVER_PACKAGES = new Set([
  'pg', 'postgres', 'mysql2', 'better-sqlite3', '@prisma/client', 'mongoose', 'mongodb', 'ioredis', 'redis', 'nodemailer', 'resend',
  'bcrypt', 'argon2', 'firebase-admin', 'stripe', '@node-rs/argon2', '@libsql/client',
]);
/** El empaquetador les pone su valor al compilar. */
const INLINED_ENV = /^(NODE_ENV|MODE|DEV|PROD|SSR|BASE_URL|SITE|ASSETS_PREFIX|NEXT_PUBLIC_\w+|PUBLIC_\w+|VITE_\w+)$|^(VERCEL_ENV|NEXT_RUNTIME)$/;

const packageOf = (specifier: string): string => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

/** Certeza con la que un paquete no puede ir al navegador; undefined si puede. */
function serverOnly(specifier: string): 'confirmed' | 'probable' | undefined {
  if (specifier === 'server-only' || specifier.startsWith('node:')) return 'confirmed';
  if (BUILT_IN.has(packageOf(specifier)) && !/^(buffer|events|util|url|path|process|punycode|querystring|string_decoder|assert|stream|crypto)$/.test(packageOf(specifier))) return 'confirmed';
  return SERVER_PACKAGES.has(packageOf(specifier)) ? 'probable' : undefined;
}

/** Componentes que Astro envía al navegador: los que llevan `client:*`. */
function islandsOf({ node, astro }: Source): string[] {
  const hydrated = new Set(astro?.tags.filter((tag) => tag.isHydrated).map((tag) => tag.name));
  return hydrated.size === 0 ? [] : importedAs(node, hydrated);
}

/** Archivos de los que salen unos componentes, por el nombre del archivo importado. */
const importedAs = (node: FileNode, names: Set<string>): string[] => (node.dependencies ?? [])
  .filter(({ specifier, resolvedPath }) => resolvedPath && names.has(specifier.replace(/^.*\//, '').replace(/\.\w+$/, '')))
  .flatMap(({ resolvedPath }) => resolvedPath ?? []);

/** Todo lo que acaba en el navegador, siguiendo los imports. Una acción de servidor corta el camino. */
function clientFiles(sources: Source[]): Set<string> {
  const byPath = new Map(sources.map((entry) => [entry.path, entry]));
  const reached = new Set(sources.flatMap((entry) => hasDirective(entry.source, 'use client') ? [entry.path] : islandsOf(entry)));
  for (const file of reached) {
    for (const next of byPath.get(file)?.node.internalImports ?? []) {
      const target = byPath.get(next);
      if (target && !hasDirective(target.source, 'use server')) reached.add(next);
    }
  }
  return reached;
}

const serverImports = ({ node }: Source): Fact[] => (node.dependencies ?? []).flatMap(({ specifier, typeOnly, external, line }) => {
  const confidence = external && !typeOnly ? serverOnly(specifier) : undefined;
  return confidence ? [{ kind: 'server-code-in-client', line, params: { p0: specifier }, confidence }] : [];
});

const ENV_OBJECT = /^(process\.env|import\.meta\.env)$/;

/** `process.env.API_KEY` en el navegador vale undefined, salvo que se compruebe que se está en el servidor. */
function hiddenEnv({ source }: Source): Fact[] {
  if (/typeof window\s*[!=]==/.test(source.getFullText())) return [];
  const names = new Map<string, Fact>();
  for (const access of nodesOf(source, SyntaxKind.PropertyAccessExpression)) {
    if (!ENV_OBJECT.test(access.getExpression().getText()) || INLINED_ENV.test(access.getName()) || names.has(access.getName())) continue;
    names.set(access.getName(), factAt('server-env-in-client', access, access.getName()));
  }
  return [...names.values()];
}

const RUNS_ON_BOTH = ['next', 'astro'];

/** Código, paquetes y variables del servidor que acaban en el navegador, en Next.js y Astro. */
export function clientBoundaryFacts(sources: Source[], root: string): Map<string, Fact[]> {
  const manifestsOf = createManifestFinder(root);
  const crosses = (file: string): boolean => manifestsOf(file).some(({ dependencies }) => RUNS_ON_BOTH.some((name) => dependencies.has(name)));
  const inClient = clientFiles(sources.filter(({ path: file }) => crosses(file)));
  return new Map(sources.filter(({ path: file }) => inClient.has(file)).map((entry) => [entry.path, [...serverImports(entry), ...hiddenEnv(entry)]]));
}

const USES_STATE = /\b(useState|useReducer|createSignal|useSignal|signal)\s*[(<]/;
const HANDLES_EVENTS = /\son(Click|Change|Submit|Input|KeyDown|PointerDown|Press)=\{/;
const EAGER_LIMIT = 3;
const SAFE_HTML = /sanitize|purify|escape|JSON\.stringify/i;

/** `iconos[nombre]`, con `iconos` importado: es texto del proyecto, no de un visitante. */
function isOwnText(sf: SourceFile, value: string): boolean {
  if (SAFE_HTML.test(value)) return true;
  const [name] = /^[\w$]+/.exec(value) ?? [];
  if (!name || value.includes('(')) return false;
  if (sf.getImportDeclarations().some((declaration) => declaration.getNamedImports().some((named) => named.getName() === name) || declaration.getDefaultImport()?.getText() === name)) return true;
  const origin = sf.getVariableDeclaration(name)?.getInitializer()?.getText();
  return origin !== undefined && /^[\w$]+[.[]/.test(origin) && !origin.startsWith('Astro.') && isOwnText(sf, origin);
}

/** Una isla con estado y sin `client:*` se pinta, pero sus botones no hacen nada. */
function deadIslands({ astro, node }: Source, texts: Map<string, string>): Fact[] {
  return (astro?.tags ?? []).filter((tag) => !tag.isHydrated).flatMap((tag): Fact[] => {
    const file = importedAs(node, new Set([tag.name])).find((target) => /\.[jt]sx$/.test(target));
    const text = file && texts.get(file);
    return text && USES_STATE.test(text) && HANDLES_EVENTS.test(text) ? [{ kind: 'dead-island', line: tag.line, params: { p0: tag.name } }] : [];
  });
}

function eagerIslands({ astro }: Source): Fact[] {
  const eager = (astro?.tags ?? []).filter(({ directive }) => directive === 'client:load');
  return eager.length > EAGER_LIMIT ? [{ kind: 'eager-islands', line: eager[0].line, params: { p0: eager.length } }] : [];
}

/** Hallazgos propios de las páginas de Astro. */
export function astroFacts(sources: Source[]): Map<string, Fact[]> {
  const texts = new Map(sources.map(({ path: file, source }) => [file, source.getFullText()]));
  return new Map(sources.filter(({ astro }) => astro).map((entry) => [entry.path, [
    ...deadIslands(entry, texts), ...eagerIslands(entry),
    ...(entry.astro?.rawHtml ?? []).filter(({ value }) => !isOwnText(entry.source, value)).map(({ line, value }): Fact => ({ kind: 'unsafe-html', line, params: { p0: value } })),
    ...(entry.astro?.scriptEnv ?? []).filter(({ name }) => !INLINED_ENV.test(name)).map(({ line, name }): Fact => ({ kind: 'server-env-in-client', line, params: { p0: name } })),
    ...(entry.astro?.deadClicks ?? []).map(({ line, name }): Fact => ({ kind: 'dead-click', line, params: { p0: name } })),
  ]]));
}

const EXPORTS_COMPONENT = /^[A-Z]/;

/** `async function Page()` con "use client": React no puede pintar un componente de cliente asíncrono. */
export function asyncClientComponents(sf: SourceFile): Fact[] {
  if (!hasDirective(sf, 'use client')) return [];
  return sf.getFunctions().filter((fn) => fn.isAsync() && EXPORTS_COMPONENT.test(fn.getName() ?? '') && fn.isExported() && fn.getDescendants().some(Node.isJsxOpeningElement))
    .map((fn) => factAt('async-client-component', fn, fn.getName() ?? ''));
}
