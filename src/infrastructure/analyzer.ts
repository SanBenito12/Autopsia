import { ts } from 'ts-morph';
import { SourceAnalyzer } from '../application/ports';
import { createPlatformResolver } from './platform';
import { buildGraph } from './scanner';
import { inventorySources } from './source-files';
import { loadTsconfig } from './tsconfig';

/** Motor basado en el compilador de TypeScript. */
export const analyzer: SourceAnalyzer = {
  typescriptVersion: ts.version,
  buildGraph,
  loadTsconfig,
  inventorySources,
  platformOf: (root) => createPlatformResolver(root, { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] })('package.json').platform,
};
