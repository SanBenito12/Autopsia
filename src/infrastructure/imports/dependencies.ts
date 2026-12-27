import { Project, SourceFile } from 'ts-morph';
import * as path from 'path';
import { rulesAtLine, parseIgnoreDirectives } from '../../domain/ignores';
import { Dependency, FileNode, FileSuppressions } from '../../domain/types';
import { Reference, referencesOf } from './references';

const ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif',
  '.ttf', '.otf', '.mp3', '.wav', '.mp4', '.mov', '.json', '.css', '.scss',
  '.less', '.sass', '.styl', '.ico', '.woff', '.woff2', '.webm', '.pdf', '.lottie', '.glb', '.wasm', '.md', '.graphql',
]);
/** Prefijos que nunca son un paquete npm: un alias sin resolver no debe pasar por externo. */
const INTERNAL_PREFIX = /^(\.|\/|@\/|~\/|#)/;

type Target = { origin: 'project'; file: string } | { origin: 'package' | 'asset' | 'broken' };

function matchesPathAlias(specifier: string, project: Project): boolean {
  return Object.keys(project.getCompilerOptions().paths ?? {}).some((pattern) => {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(specifier);
  });
}

function locate({ specifier, target }: Reference, root: string, project: Project): Target {
  if (target) {
    const file = target.getFilePath();
    return file.split(/[\\/]/).includes('node_modules') ? { origin: 'package' } : { origin: 'project', file: path.relative(root, file) };
  }
  // Los assets no participan en fronteras arquitectónicas.
  if (ASSET_EXTENSIONS.has(path.extname(specifier.replace(/\?.*$/, '')).toLowerCase())) return { origin: 'asset' };
  // Un import interno roto se declara: omitirlo podría esconder una violación. Un
  // paquete, en cambio, no necesita estar instalado para aplicar reglas por nombre.
  const normalized = specifier.replace(/\\/g, '/');
  const isInternal = INTERNAL_PREFIX.test(normalized) || path.win32.isAbsolute(specifier) || matchesPathAlias(normalized, project);
  return { origin: isInternal ? 'broken' : 'package' };
}

interface Located {
  dependency: Dependency;
  target: Target;
}

function toDependency(reference: Reference, target: Target, suppressedRules: string[]): Dependency {
  const { specifier, kind, typeOnly, at } = reference;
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
