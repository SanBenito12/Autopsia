import { Project, SourceFile } from 'ts-morph';
import * as fs from 'fs';
import * as path from 'path';
import { onlyDescribesData } from '../../domain/data-packages';
import { rulesAtLine, parseIgnoreDirectives } from '../../domain/ignores';
import { Dependency, FileNode, FileSuppressions } from '../../domain/types';
import { writtenPath } from '../astro';
import { Reference, referencesOf } from './references';

const ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif',
  '.ttf', '.otf', '.mp3', '.wav', '.mp4', '.mov', '.json', '.css', '.scss',
  '.less', '.sass', '.styl', '.ico', '.woff', '.woff2', '.webm', '.pdf', '.lottie', '.glb', '.wasm', '.md', '.graphql',
]);
/** Prefijos que nunca son un paquete npm: un alias sin resolver no debe pasar por externo. */
const INTERNAL_PREFIX = /^(\.|\/|@\/|~\/|#)/;

/** `../app/node_modules/x` es un paquete, esté o no instalado. */
const INSTALLED = /(^|\/)node_modules\//;

/** Carpetas que crea el build: no existen en un proyecto recién clonado. */
const BUILD_OUTPUT = /^(dist|build|out|\.next|\.output|web-build)$/;

/** `../dist/api` antes de compilar: el import está bien, solo falta el build. */
function awaitsBuild({ specifier, at }: Reference, root: string): boolean {
  if (!specifier.startsWith('.')) return false;
  const target = path.resolve(path.dirname(at.getSourceFile().getFilePath()), specifier);
  const parts = path.relative(root, target).split(path.sep);
  const output = parts.findIndex((part) => BUILD_OUTPUT.test(part));
  return output >= 0 && !fs.existsSync(path.join(root, ...parts.slice(0, output + 1)));
}

const UNREAD_COMPONENT = /\.(vue|svelte)$/i;
const ROOT_ALIAS = /^[@~]\//;

function isUnreadComponent({ specifier, at }: Reference, root: string): boolean {
  if (!UNREAD_COMPONENT.test(specifier)) return false;
  const inRoot = specifier.replace(ROOT_ALIAS, '');
  const places = specifier.startsWith('.') ? [path.dirname(at.getSourceFile().getFilePath())] : [path.join(root, 'src'), root];
  return places.some((place) => fs.existsSync(path.resolve(place, inRoot)));
}

type Target = { origin: 'project'; file: string } | { origin: 'package' | 'asset' | 'broken' };

function matchesPathAlias(specifier: string, project: Project): boolean {
  return Object.keys(project.getCompilerOptions().paths ?? {}).some((pattern) => {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(specifier);
  });
}

function locate(reference: Reference, root: string, project: Project): Target {
  const { specifier, target } = reference;
  if (target) {
    const file = target.getFilePath();
    return file.split(/[\\/]/).includes('node_modules') ? { origin: 'package' } : { origin: 'project', file: writtenPath(path.relative(root, file)) };
  }
  // Un `.vue` que está en su sitio no es un import roto: el proyecto ya avisa de que no se puede leer.
  if (isUnreadComponent(reference, root)) return { origin: 'asset' };
  // Los assets y lo compilado no participan en fronteras arquitectónicas.
  const isAsset = ASSET_EXTENSIONS.has(path.extname(specifier.replace(/\?.*$/, '')).toLowerCase());
  if (isAsset || awaitsBuild(reference, root)) return { origin: 'asset' };
  // Un import interno roto se declara: omitirlo podría esconder una violación. Un
  // paquete, en cambio, no necesita estar instalado para aplicar reglas por nombre.
  const normalized = specifier.replace(/\\/g, '/');
  if (INSTALLED.test(normalized)) return { origin: 'package' };
  const isInternal = INTERNAL_PREFIX.test(normalized) || path.win32.isAbsolute(specifier) || matchesPathAlias(normalized, project);
  return { origin: isInternal ? 'broken' : 'package' };
}

interface Located {
  dependency: Dependency;
  target: Target;
}

function toDependency(reference: Reference, target: Target, suppressedRules: string[]): Dependency {
  const { specifier, kind, typeOnly, at, names } = reference;
  const position = at.getSourceFile().getLineAndColumnAtPos(at.getStart());
  if (reference.isComputed) return { specifier, kind, ...position, typeOnly, external: false, resolved: false, unanalyzable: true };
  const isInternal = target.origin === 'project' || target.origin === 'broken';
  return {
    specifier,
    kind,
    ...position,
    suppressedRules,
    typeOnly,
    external: !isInternal,
    ...(!isInternal && onlyDescribesData(specifier, names) && { describesOnly: true }),
    ...(target.origin === 'project' && { resolvedPath: target.file }),
    resolved: target.origin !== 'broken',
  };
}

/** Reglas suprimidas por import, solo si algún comentario autopsia-ignore aplica. */
function collectSuppressions(located: Located[]): FileSuppressions | undefined {
  const suppressions: FileSuppressions = { internal: {}, external: {} };
  let hasAny = false;
  for (const { dependency: { specifier, suppressedRules = [] }, target } of located) {
    if (suppressedRules.length === 0 || target.origin === 'asset' || target.origin === 'broken') continue;
    const [group, key] = target.origin === 'project' ? [suppressions.internal, target.file] : [suppressions.external, specifier];
    group[key] = [...new Set([...(group[key] ?? []), ...suppressedRules])];
    hasAny = true;
  }
  return hasAny ? suppressions : undefined;
}

export type FileImports = Pick<FileNode, 'internalImports' | 'typeOnlyImports' | 'externalImports' | 'dependencies' | 'suppressions'>;

export function resolveImports(sf: SourceFile, root: string): FileImports {
  const ignores = parseIgnoreDirectives(sf.getFullText());
  const located = referencesOf(sf).map((reference): Located => {
    const target: Target = reference.isComputed ? { origin: 'broken' } : locate(reference, root, sf.getProject());
    return { target, dependency: toDependency(reference, target, rulesAtLine(ignores, reference.directiveLine)) };
  });
  const internal = (typeOnly: boolean): string[] => located.flatMap(({ target, dependency }) =>
    target.origin === 'project' && dependency.typeOnly === typeOnly ? [target.file] : []);
  const suppressions = collectSuppressions(located);
  return {
    internalImports: internal(false),
    typeOnlyImports: internal(true),
    externalImports: located.filter(({ target }) => target.origin === 'package').map(({ dependency }) => dependency.specifier),
    dependencies: located.map(({ dependency }) => dependency),
    ...(suppressions && { suppressions }),
  };
}
