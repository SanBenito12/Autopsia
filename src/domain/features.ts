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
