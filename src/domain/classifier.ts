import { AutopsiaConfig } from './types';

/**
 * Convierte un patrón simple con asterisco a RegExp.
 * Ej: "src/presentation/(asterisco)" matchea cualquier archivo bajo esa carpeta.
 * Con "./" delante, la carpeta tiene que estar en la raíz del proyecto.
 */
function patternToRegex(pattern: string): RegExp {
  const isFromRoot = pattern.startsWith('./');
  const escaped = (isFromRoot ? pattern.slice(2) : pattern)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\//g, '[\\/\\\\]');
  return new RegExp(isFromRoot ? `^${escaped}` : escaped, 'i');
}

export function matchingEvidence(relPath: string, config: AutopsiaConfig): { layer: string; patterns: string[]; files: string[] }[] {
  const normalized = relPath.replace(/\\/g, '/');
  return config.layers.map(layer => ({ layer: layer.name,
    patterns: (layer.patterns ?? []).filter(pattern => patternToRegex(pattern).test(normalized)),
    files: (layer.files ?? []).filter(file => file === normalized),
  })).filter(match => match.patterns.length > 0 || match.files.length > 0);
}

export function matchingLayers(relPath: string, config: AutopsiaConfig): string[] {
  return matchingEvidence(relPath, config).map(match => match.layer);
}

export function classifyFile(relPath: string, config: AutopsiaConfig): string | null {
  return matchingLayers(relPath, config)[0] ?? null;
}
