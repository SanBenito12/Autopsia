import { Project, SourceFile } from 'ts-morph';
import * as path from 'path';
import { classifyFile } from '../domain/classifier';
import { parseIgnoreDirectives, rulesAtLine } from '../domain/ignores';
import { roleOf } from '../domain/layer-role';
import { AutopsiaConfig, CodeFact, FileNode } from '../domain/types';
import { Fact } from './checks/ast';
import { duplicateFunctionFacts } from './checks/duplicates';
import { resolveImports } from './imports/dependencies';
import { createPlatformResolver } from './platform';
import { collectCodeFacts } from './quality';
import { DEFAULT_IGNORE, inventorySources, isIgnored } from './source-files';
import { loadTsconfig } from './tsconfig';

interface Source {
  path: string;
  source: SourceFile;
}

/** Archivos del proyecto, con el tsconfig que permite a ts-morph resolver sus path aliases. */
function loadSources(root: string, config: AutopsiaConfig, tsconfigPath?: string): Source[] {
  const { options } = loadTsconfig(root, tsconfigPath);
  const project = new Project({ compilerOptions: options, skipAddingFilesFromTsConfig: true });
  project.addSourceFilesAtPaths([
    path.join(root, '**/*.ts'),
    path.join(root, '**/*.tsx'),
    `!${path.join(root, '**/node_modules/**')}`,
    `!${path.join(root, '**/*.d.ts')}`,
  ]);
  const javascript = new Set(inventorySources(root, config).javascript);
  for (const file of javascript) project.addSourceFileAtPathIfExists(path.join(root, file));

  const ignore = [...DEFAULT_IGNORE, ...(config.ignore ?? [])];
  // Un import puede arrastrar JavaScript que el inventario dejó fuera.
  const isSource = (file: string) => /\.tsx?$/i.test(file) || javascript.has(file.replace(/\\/g, '/'));
  return project.getSourceFiles()
    .map((source) => ({ source, path: path.relative(root, source.getFilePath()) }))
    .filter(({ path: file }) => !isIgnored(file, ignore) && isSource(file));
}

function withSuppressions(facts: Fact[], sf: SourceFile): CodeFact[] {
  const ignores = parseIgnoreDirectives(sf.getFullText());
  return facts.map((fact) => {
    const suppressedRules = rulesAtLine(ignores, fact.line);
    return suppressedRules.length > 0 ? { ...fact, suppressedRules } : fact;
  });
}

export function buildGraph(root: string, config: AutopsiaConfig, tsconfigPath?: string): FileNode[] {
  const sources = loadSources(root, config, tsconfigPath);
  const duplicates = duplicateFunctionFacts(sources);
  const runtimeOf = createPlatformResolver(root, config);

  return sources
    .map(({ source, path: file }): FileNode => {
      const layer = classifyFile(file, config);
      const isDomain = layer !== null && roleOf(layer) === 'domain';
      const facts = [
        ...collectCodeFacts(source, config.limits, { ...runtimeOf(file), domain: isDomain }),
        ...(duplicates.get(file) ?? []),
      ];
      return {
        path: file,
        layer,
        ...resolveImports(source, root),
        ...(facts.length > 0 && { codeFacts: withSuppressions(facts, source) }),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}
