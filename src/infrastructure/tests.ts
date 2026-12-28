import * as fs from 'fs';
import * as path from 'path';
import { Project, SourceFile } from 'ts-morph';
import { parseIgnoreDirectives, rulesAtLine } from '../domain/ignores';
import { AutopsiaConfig, FileNode } from '../domain/types';
import { countTests, testQualityFacts } from './checks/test-quality';
import { testFiles } from './source-files';

const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '/index.ts', '/index.js'];
const CHECKS_SOMETHING = /\b(expect|assert\w*)\s*[(.]/;

/** Archivo al que lleva un import; los tests se leen sin compilar, así que se busca a mano. */
function fileOf(specifier: string, folder: string, root: string): string | undefined {
  const written = specifier.replace(/\.js$/, '');
  // `@/x` y `~/x` apuntan casi siempre a src/ o a la raíz.
  const starts = specifier.startsWith('.') ? [folder] : /^[@~]\//.test(specifier) ? [path.join(root, 'src'), root] : [];
  return starts.flatMap((start) => EXTENSIONS.map((extension) => path.resolve(start, written.replace(/^[@~]\//, '')) + extension))
    .find((name) => fs.statSync(name, { throwIfNoEntry: false })?.isFile());
}

const importedFiles = (sf: SourceFile, root: string): string[] => sf.getImportDeclarations()
  .flatMap((declaration) => fileOf(declaration.getModuleSpecifierValue(), path.dirname(sf.getFilePath()), root) ?? []).map((file) => path.relative(root, file));

/** Helpers del proyecto, importados por ruta relativa, que traen sus propias comprobaciones. */
function assertingImports(sf: SourceFile): Set<string> {
  const folder = path.dirname(sf.getFilePath());
  return new Set(sf.getImportDeclarations().flatMap((declaration) => {
    const specifier = declaration.getModuleSpecifierValue();
    const file = specifier.startsWith('.') ? fileOf(specifier, folder, folder) : undefined;
    if (!file || !CHECKS_SOMETHING.test(fs.readFileSync(file, 'utf8'))) return [];
    const names = declaration.getNamedImports().map((named) => named.getAliasNode()?.getText() ?? named.getName());
    return [...names, declaration.getDefaultImport()?.getText() ?? [], declaration.getNamespaceImport()?.getText() ?? []].flat();
  }));
}

/** Juzga los tests por su sintaxis, sin compilarlos: no forman parte del grafo ni de la cobertura. */
export function analyzeTests(root: string, config: AutopsiaConfig): FileNode[] {
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true, compilerOptions: { allowJs: true } });
  return testFiles(root, config).flatMap((file) => {
    const source = project.addSourceFileAtPathIfExists(path.join(root, file));
    if (!source) return [];
    const facts = testQualityFacts(source, assertingImports(source));
    const ignores = parseIgnoreDirectives(source.getFullText());
    const codeFacts = facts.map((fact) => ({ ...fact, suppressedRules: rulesAtLine(ignores, fact.line) }));
    return [{ path: path.normalize(file), layer: null, internalImports: importedFiles(source, root), externalImports: [], typeOnlyImports: [], codeFacts, testCount: countTests(source) }];
  });
}
