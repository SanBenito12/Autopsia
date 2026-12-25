import { DiagnosticMessage } from '../../shared/i18n';
import { FeatureInfo, getFeatureInfo, isPublicApiFile } from '../features';
import { AutopsiaConfig, FeatureRuleConfig, FileNode, Violation } from '../types';
import { toViolation } from '../violation';
import { internalOccurrences } from './occurrences';

const RULE = 'feature-boundaries';
const DEFAULT_PATTERNS = ['src/features/*', 'features/*'];

interface Crossing {
  from: string;
  source: FeatureInfo | null;
  target: FeatureInfo;
  importedPath: string;
}

/** Qué límite rompe un import que entra en otra feature, si rompe alguno. */
function brokenBoundary(crossing: Crossing, rule: FeatureRuleConfig): { message: DiagnosticMessage; detail: DiagnosticMessage } | null {
  const { from, source, target, importedPath } = crossing;
  const allowed = source ? rule.allowedCrossImports?.[source.featureName] : undefined;
  if (source && allowed && !allowed.includes(target.featureName)) {
    return {
      message: { code: 'rule.featureBoundaries.disallowed', params: { p0: source.featureName, p1: target.featureName } },
      detail: { code: 'rule.import', params: { p0: importedPath } },
    };
  }
  if (rule.enforcePublicApi === false || isPublicApiFile(importedPath, target.featureDir)) return null;
  return {
    message: { code: 'rule.featureBoundaries.private', params: { p0: source?.featureName ?? from, p1: target.featureName } },
    detail: { code: 'rule.featureBoundaries.publicHint', params: { p0: target.featureName, p1: importedPath } },
  };
}

/**
 * Regla: Aislamiento entre Features y Protección de API Pública.
 * - Impide importar submódulos privados de otra feature (debe pasar por su index.ts).
 * - Respeta allowedCrossImports si está configurado.
 */
export function checkFeatureBoundaries(nodes: FileNode[], config: AutopsiaConfig): Violation[] {
  const rule = config.features;
  if (!rule) return [];
  const patterns = rule.patterns?.length ? rule.patterns : DEFAULT_PATTERNS;

  return nodes.flatMap((node) => {
    const source = getFeatureInfo(node.path, patterns);
    return internalOccurrences(node).flatMap(({ target: importedPath, line, isSuppressed }) => {
      const target = getFeatureInfo(importedPath, patterns);
      if (!target || source?.featureName === target.featureName) return [];
      const broken = brokenBoundary({ from: node.path, source, target, importedPath }, rule);
      return broken ? [toViolation({ rule: RULE, file: node.path, line, ...broken, isSuppressed: isSuppressed(RULE) })] : [];
    });
  });
}
