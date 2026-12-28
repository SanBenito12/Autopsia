/** Solo tienen sentido con las capas que declaró el proyecto. */
export const LAYER_RULES = new Set(['dependency-direction', 'direct-data-access', 'forbidden-external', 'feature-boundaries', 'domain-purity']);

export const ARCH_RULES = new Set([...LAYER_RULES, 'circular-deps']);

export const UI_QUALITY_RULES = new Set([
  'scrollview-map',
  'flatlist-performance',
  'component-size',
  'memory-leak',
  'render-bottleneck',
  'runtime-safety',
  'react-hooks',
  'bug-risk',
  'security',
  'clean-code',
  'unused-export',
  'contracts',
  'test-quality',
  'broken-flow',
  'api-calls',
  'unfinished',
  'release-ready',
]);

export const CLEAN_CODE_RULES = new Set(['clean-code', 'component-size', 'unused-export']);
