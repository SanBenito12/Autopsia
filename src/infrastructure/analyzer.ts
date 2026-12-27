import { ts } from 'ts-morph';
import { SourceAnalyzer } from '../application/ports';
import { planChanges } from './code-changes';
import { createPlatformResolver } from './platform';
import { analyze, buildGraph } from './scanner';
import { loadTsconfig } from './tsconfig';

/** Motor basado en el compilador de TypeScript. */
export const analyzer: SourceAnalyzer = {
  typescriptVersion: ts.version,
  analyze,
  buildGraph,
  loadTsconfig,
  planChanges,
  platformOf: (root) => createPlatformResolver(root, { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] })('package.json').platform,
};
