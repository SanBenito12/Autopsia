export interface FeatureInfo {
  featureName: string;
  featureDir: string;
}

/**
 * Determina si una ruta pertenece a una feature según los patrones configurados.
 * Patrones típicos: ["src/features/*", "features/*", "src/modules/*"]
 */
export function getFeatureInfo(filePath: string, patterns: string[]): FeatureInfo | null {
  const normalized = filePath.replace(/\\/g, '/');
  for (const pattern of patterns) {
    const folder = pattern.replace(/\\/g, '/').replace(/\/\*?$/, '');
    const prefix = folder ? `${folder}/` : '';
    if (!normalized.startsWith(prefix)) continue;
    const featureName = normalized.slice(prefix.length).split('/')[0];
    if (featureName) return { featureName, featureDir: prefix + featureName };
  }
  return null;
}

const parentOf = (folder: string): string => folder.slice(0, folder.lastIndexOf('/'));

/** Dos features distintas de la misma carpeta, como features/cart y features/auth. */
export const areSiblings = (a: FeatureInfo, b: FeatureInfo): boolean =>
  a.featureDir !== b.featureDir && parentOf(a.featureDir) === parentOf(b.featureDir);

/** Feature-Sliced Design permite un cruce si la otra feature lo publica a propósito en `@x`. */
export const isCrossApiFile = (filePath: string, { featureDir }: FeatureInfo): boolean =>
  filePath.replace(/\\/g, '/').startsWith(`${featureDir}/@x/`);

/**
 * Determina si una ruta corresponde al punto de entrada público de una feature.
 * Ejemplos válidos: features/auth/index.ts, features/auth/index.tsx, features/auth/public.ts
 */
export function isPublicApiFile(filePath: string, featureDir: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized === featureDir) return true;
  if (!normalized.startsWith(`${featureDir}/`)) return false;
  return /^(index|public)(\.(ios|android|native|web))?\.(ts|tsx|js|jsx|d\.ts)$/.test(normalized.slice(featureDir.length + 1));
}
