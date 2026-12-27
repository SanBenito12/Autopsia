import * as fs from 'fs';
import * as path from 'path';
import { Project, SourceFile } from 'ts-morph';
import { parseIgnoreDirectives, rulesAtLine } from '../domain/ignores';
import { AutopsiaConfig, FileNode } from '../domain/types';
import { testQualityFacts } from './checks/test-quality';
import { testFiles } from './source-files';

const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '/index.ts', '/index.js'];
const CHECKS_SOMETHING = /\b(expect|assert\w*)\s*[(.]/;

/** Helpers del proyecto, importados por ruta relativa, que traen sus propias comprobaciones. */
function assertingImports(sf: SourceFile): Set<string> {
  const folder = path.dirname(sf.getFilePath());
  return new Set(sf.getImportDeclarations().flatMap((declaration) => {
    const specifier = declaration.getModuleSpecifierValue();
    if (!specifier.startsWith('.')) return [];
    const target = path.resolve(folder, specifier.replace(/\.js$/, ''));
    const file = EXTENSIONS.map((extension) => target + extension).find((name) => fs.statSync(name, { throwIfNoEntry: false })?.isFile());
    if (!file || !CHECKS_SOMETHING.test(fs.readFileSync(file, 'utf8'))) return [];
    const names = declaration.getNamedImports().map((named) => named.getAliasNode()?.getText() ?? named.getName());
    return [...names, declaration.getDefaultImport()?.getText() ?? [], declaration.getNamespaceImport()?.getText() ?? []].flat();
  }));
}

/** Juzga los tests por su sintaxis, sin compilarlos: no forman parte del grafo ni de la cobertura. */
export function analyzeTests(root: string, config: AutopsiaConfig): FileNode[] {
  if (config.rules?.['test-quality'] === 'off') return [];
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true, compilerOptions: { allowJs: true } });
  return testFiles(root, config).flatMap((file) => {
    const source = project.addSourceFileAtPathIfExists(path.join(root, file));
    if (!source) return [];
    const facts = testQualityFacts(source, assertingImports(source));
    if (facts.length === 0) return [];
    const ignores = parseIgnoreDirectives(source.getFullText());
    const codeFacts = facts.map((fact) => ({ ...fact, suppressedRules: rulesAtLine(ignores, fact.line) }));
    return [{ path: path.normalize(file), layer: null, internalImports: [], externalImports: [], typeOnlyImports: [], codeFacts }];
  });
}
