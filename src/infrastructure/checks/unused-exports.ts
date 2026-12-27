import * as fs from 'fs';
import * as path from 'path';
import { SourceFile, ts } from 'ts-morph';
import { FileNode } from '../../domain/types';
import { projectTexts } from '../source-files';
import { Fact } from './ast';

export interface LinkedSource {
  path: string;
  source: SourceFile;
  node: FileNode;
}

interface Exported {
  name: string;
  line: number;
}

/** Todo el módulo cuenta como usado: `import * as x`, `export *`, import() y require(). */
const EVERYTHING = '*';
/** Los barrels son la API pública: que nadie la use dentro del proyecto no es un problema. */
const PUBLIC_API = /(^|[\\/])(index|public)(\.(ios|android|native|web))?\.[cm]?[jt]sx?$/i;
const WORD = /[A-Za-z_$][\w$]*/g;

const isExported = (statement: ts.Statement): boolean => {
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
  return modifiers.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) &&
    !modifiers.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword);
};

/** Los tipos no cuentan: exportar las props de un componente es documentación, no código muerto. */
function declaredNames(statement: ts.Statement): ts.Identifier[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name }) => ts.isIdentifier(name) ? [name] : []);
  }
  const isDeclaration = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement);
  return isDeclaration && statement.name ? [statement.name] : [];
}

function exportsOf({ compilerNode: file }: SourceFile): Exported[] {
  return file.statements.filter(isExported).flatMap(declaredNames)
    .map((name) => ({ name: name.text, line: file.getLineAndCharacterOfPosition(name.getStart(file)).line + 1 }));
}

function importedNames({ importClause }: ts.ImportDeclaration): string[] {
  const bindings = importClause?.namedBindings;
  if (!bindings) return [];
  if (ts.isNamespaceImport(bindings)) return [EVERYTHING];
  return bindings.elements.map(({ propertyName, name }) => (propertyName ?? name).text);
}

const reexportedNames = ({ exportClause }: ts.ExportDeclaration): string[] =>
  exportClause && ts.isNamedExports(exportClause)
    ? exportClause.elements.map(({ propertyName, name }) => (propertyName ?? name).text)
    : [EVERYTHING];

/** Módulo escrito y nombres que toma de él cada import o reexport. */
function usagesOf({ compilerNode: file }: SourceFile): [specifier: string, names: string[]][] {
  return file.statements.flatMap((statement): [string, string[]][] => {
    const isLink = ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement);
    if (!isLink || !statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) return [];
    const names = ts.isImportDeclaration(statement) ? importedNames(statement) : reexportedNames(statement);
    return [[statement.moduleSpecifier.text, names]];
  });
}

/** Nombres que el resto del proyecto toma de cada archivo. */
function collectUsages(sources: LinkedSource[]): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  for (const { source, node } of sources) {
    const targets = new Map((node.dependencies ?? []).map(({ specifier, resolvedPath }) => [specifier, resolvedPath]));
    const dynamic = (node.dependencies ?? []).filter(({ kind }) => kind === 'dynamic-import' || kind === 'require');
    const usages = [...usagesOf(source), ...dynamic.map(({ specifier }): [string, string[]] => [specifier, [EVERYTHING]])];
    for (const [specifier, names] of usages) {
      const target = targets.get(specifier);
      if (target) used.set(target, new Set([...(used.get(target) ?? []), ...names]));
    }
  }
  return used;
}

/** Palabras de los archivos que el análisis no incluye: tests, stories, plantillas .vue… */
function wordsOutside(root: string, analyzed: Set<string>): Set<string> {
  const outside = projectTexts(root).filter((file) => !analyzed.has(path.normalize(file)));
  return new Set(outside.flatMap((file) => fs.readFileSync(path.join(root, file), 'utf8').match(WORD) ?? []));
}

/**
 * Exports que nadie importa. Solo mira archivos que sí se usan desde otra parte:
 * uno al que nadie apunta puede ser una ruta, una entrada o una configuración.
 */
export function unusedExportFacts(sources: LinkedSource[], root: string): Map<string, Fact[]> {
  const used = collectUsages(sources);
  const candidates = sources.flatMap(({ path: file, source }) => {
    const names = used.get(file);
    if (!names || names.has(EVERYTHING) || PUBLIC_API.test(file)) return [];
    const exported = exportsOf(source);
    // Si solo se importan sus tipos, el resto lo usa quien arranca la app: App.tsx con las rutas tipadas.
    if (!exported.some(({ name }) => names.has(name))) return [];
    return exported.filter(({ name }) => !names.has(name)).map((entry) => ({ file, ...entry }));
  });
  const facts = new Map<string, Fact[]>();
  if (candidates.length === 0) return facts;
  const mentioned = wordsOutside(root, new Set(sources.map((entry) => entry.path)));
  for (const { file, name, line } of candidates) {
    if (mentioned.has(name)) continue;
    facts.set(file, [...(facts.get(file) ?? []), { kind: 'unused-export', line, params: { p0: name } }]);
  }
  return facts;
}
