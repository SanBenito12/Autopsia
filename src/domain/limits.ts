import { QualityLimits } from './types';

/**
 * Límites por defecto. La complejidad usa el umbral de SonarSource (15). El de
 * función es algo más laxo que las 50 líneas de ESLint, para señalar solo los
 * casos claros, y no cuenta líneas vacías ni comentarios.
 */
export const DEFAULT_LIMITS: Required<QualityLimits> = {
  componentLines: 250, hookLines: 150, functionLines: 60, fileLines: 500,
  cognitiveComplexity: 15, nestingDepth: 4, parameters: 4,
};
