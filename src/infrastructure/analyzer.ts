import { ts } from 'ts-morph';
import { SourceAnalyzer } from '../application/ports';
import { createPlatformResolver } from './platform';
import { analyze, buildGraph } from './scanner';
import { loadTsconfig } from './tsconfig';

/** Motor basado en el compilador de TypeScript. */
export const analyzer: SourceAnalyzer = {
  typescriptVersion: ts.version,
  analyze,
  buildGraph,
  loadTsconfig,
  platformOf: (root) => createPlatformResolver(root, { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] })('package.json').platform,
};
