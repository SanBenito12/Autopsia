import { dependencySuppressed, isSuppressed } from '../ignores';
import { Dependency, FileNode } from '../types';

/** Un import que ejecuta código, con su evidencia si el grafo la tiene. */
export interface Occurrence {
  /** Ruta resuelta (interno) o especificador (externo) */
  target: string;
  line?: number;
  describesOnly?: boolean;
  isSuppressed: (rule: string) => boolean;
}

function withEvidence(dependencies: Dependency[], targetOf: (d: Dependency) => string): Occurrence[] {
  return dependencies.map((dependency) => ({
    target: targetOf(dependency),
    line: dependency.line,
    describesOnly: dependency.describesOnly,
    isSuppressed: (rule) => dependencySuppressed(dependency, rule),
  }));
}

/** Imports de valor hacia otros archivos del proyecto. Los de solo tipos no acoplan en ejecución. */
export function internalOccurrences(node: FileNode): Occurrence[] {
  if (node.dependencies) {
    const internal = node.dependencies.filter((d) => !d.external && d.resolvedPath && !d.typeOnly);
    return withEvidence(internal, (d) => d.resolvedPath ?? d.specifier);
  }
  return node.internalImports.map((target) => ({ target, isSuppressed: (rule) => isSuppressed(node, rule, { internal: target }) }));
}

/** Imports de valor hacia paquetes. */
export function externalOccurrences(node: FileNode): Occurrence[] {
  if (node.dependencies) {
    const external = node.dependencies.filter((d) => d.external && !d.typeOnly && node.externalImports.includes(d.specifier));
    return withEvidence(external, (d) => d.specifier);
  }
  return node.externalImports.map((target) => ({ target, isSuppressed: (rule) => isSuppressed(node, rule, { external: target }) }));
}

/** `@supabase` cubre `@supabase/supabase-js`. */
export const matchesModule = (imported: string, configured: string): boolean =>
  imported === configured || imported.startsWith(`${configured}/`);
