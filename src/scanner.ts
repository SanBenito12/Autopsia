import { CallExpression, ImportDeclaration, Node, Project, SourceFile, SyntaxKind, ts } from 'ts-morph';
import * as path from 'path';
import { AutopsiaConfig, CodeFact, Dependency, DependencyKind, FileNode, FileSuppressions } from './types';
import { classifyFile } from './classifier';
import { parseIgnoreDirectives } from './ignores';
import { loadTsconfig } from './tsconfig';
import { collectCodeFacts } from './quality';
import { duplicateFunctionFacts } from './checks/duplicates';
import { Fact } from './checks/ast';
import { createPlatformResolver } from './platform';
import { roleOf } from './layer-role';
import { DEFAULT_IGNORE, inventorySources, isIgnored } from './source-files';

const ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif',
  '.ttf', '.otf', '.mp3', '.wav', '.mp4', '.mov', '.json', '.css', '.scss',
  '.less', '.sass', '.styl', '.ico', '.woff', '.woff2', '.webm', '.pdf', '.lottie', '.glb', '.wasm', '.md', '.graphql',
]);
/** Prefijos que nunca son un paquete npm: un alias sin resolver no debe pasar por externo. */
const ALIAS_PREFIX = /^(@\/|~\/|#)/;

/** Only erase edges when TypeScript proves every binding has no value. */
function symbolIsTypeOnly(node: Node): boolean {
  let symbol = node.getSymbol();
  const seen = new Set<import('ts-morph').Symbol>();
  while (symbol && (symbol.getFlags() & ts.SymbolFlags.Alias)) {
    if (seen.has(symbol)) return false;
    seen.add(symbol);
    symbol = symbol.getAliasedSymbol();
  }
  return !!symbol && symbol.getDeclarations().length > 0 &&
    !(symbol.getFlags() & ts.SymbolFlags.Value) &&
    !!(symbol.getFlags() & ts.SymbolFlags.Type);
}

function importIsTypeOnly(decl: ImportDeclaration): boolean {
  if (decl.isTypeOnly()) return true;
  // Namespace objects and side-effect imports remain runtime dependencies.
  if (decl.getNamespaceImport()) return false;
  const bindings = decl.getNamedImports();
  const defaultImport = decl.getDefaultImport();
  return (bindings.length > 0 || !!defaultImport) &&
    (!defaultImport || symbolIsTypeOnly(defaultImport)) &&
    bindings.every(item => item.isTypeOnly() || symbolIsTypeOnly(item.getNameNode()));
}

function pathAliasMatches(specifier: string, project: Project): boolean {
  const paths = project.getCompilerOptions().paths ?? {};
  return Object.keys(paths).some((pattern) => {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(specifier);
  });
}

function callSpecifier(call: CallExpression): { specifier: string; kind: DependencyKind; unanalyzable: boolean } | null {
  const expression = call.getExpression();
  const isDynamicImport = expression.getKind() === SyntaxKind.ImportKeyword;
  const isRequire = Node.isIdentifier(expression) && expression.getText() === 'require';
  if (!isDynamicImport && !isRequire) return null;
  const first = call.getArguments()[0];
  const literal = first && (Node.isStringLiteral(first) || Node.isNoSubstitutionTemplateLiteral(first));
  return {
    specifier: literal ? first.getLiteralValue() : first?.getText() ?? '<missing argument>',
    kind: isDynamicImport ? 'dynamic-import' : 'require',
    unanalyzable: !literal,
  };
}

function resolveDependencies(sourceFile: SourceFile, root: string): {
  internal: { resolved: string; typeOnly: boolean }[];
  external: string[];
  dependencies: Dependency[];
  suppressions?: FileSuppressions;
} {
  const internal: { resolved: string; typeOnly: boolean }[] = [];
  const external: string[] = [];
  const dependencies: Dependency[] = [];
  const project = sourceFile.getProject();

  // Comentarios autopsia-ignore-next-line / autopsia-ignore-file
  const ignores = parseIgnoreDirectives(sourceFile.getFullText());
  const suppressions: FileSuppressions = { internal: {}, external: {} };
  let hasSuppressions = false;
  const rulesAt = (line: number): string[] => [
    ...ignores.fileRules,
    ...(ignores.lineRules.get(line) ?? []),
  ];
  const record = (target: Record<string, string[]>, key: string, rules: string[]): void => {
    if (rules.length === 0) return;
    target[key] = [...new Set([...(target[key] ?? []), ...rules])];
    hasSuppressions = true;
  };

  const recordDependency = (
    spec: string,
    kind: DependencyKind,
    typeOnly: boolean,
    positionNode: Node,
    resolvedSource?: SourceFile,
    directiveLine = positionNode.getStartLineNumber(),
  ): void => {
    const suppressedRules = rulesAt(directiveLine);
    const location = { ...sourceFile.getLineAndColumnAtPos(positionNode.getStart()), suppressedRules };
    if (resolvedSource) {
      const abs = resolvedSource.getFilePath();
      if (!abs.includes('node_modules')) {
        const resolved = path.relative(root, abs);
        internal.push({ resolved, typeOnly });
        record(suppressions.internal, resolved, suppressedRules);
        dependencies.push({
          specifier: spec,
          kind,
          ...location,
          typeOnly,
          external: false,
          resolvedPath: resolved,
          resolved: true,
        });
        return;
      }
      external.push(spec);
      record(suppressions.external, spec, suppressedRules);
      dependencies.push({
        specifier: spec,
        kind,
        ...location,
        typeOnly,
        external: true,
        resolved: true,
      });
      return;
    }

    // Imports relativos/absolutos y aliases del tsconfig son internos aunque
    // estén rotos. Antes se omitían y podían esconder una violación.
    if (ASSET_EXTENSIONS.has(path.extname(spec.replace(/\?.*$/, '')).toLowerCase())) {
      dependencies.push({
        specifier: spec,
        kind,
        ...location,
        typeOnly,
        // Los assets no participan en fronteras arquitectónicas.
        external: true,
        resolved: true,
      });
      return;
    }
    const internalLooking = spec.startsWith('.') || spec.startsWith('/') || ALIAS_PREFIX.test(spec) || pathAliasMatches(spec, project);
    if (internalLooking) {
      dependencies.push({
        specifier: spec,
        kind,
        ...location,
        typeOnly,
        external: false,
        resolved: false,
      });
      return;
    }
    external.push(spec);
    record(suppressions.external, spec, suppressedRules);
    dependencies.push({
      specifier: spec,
      kind,
      ...location,
      typeOnly,
      external: true,
      // Un paquete no necesita estar instalado para aplicar reglas por nombre.
      resolved: true,
    });
  };

  for (const decl of sourceFile.getImportDeclarations()) {
    recordDependency(
      decl.getModuleSpecifierValue(),
      'import',
      importIsTypeOnly(decl),
      decl.getModuleSpecifier(),
      decl.getModuleSpecifierSourceFile(),
      decl.getStartLineNumber(),
    );
  }

  // Los barrels ya no pueden "lavar" dependencias: sus reexports forman
  // aristas reales del grafo y participan en reglas de capas y ciclos.
  for (const decl of sourceFile.getExportDeclarations()) {
    const moduleSpecifier = decl.getModuleSpecifier();
    if (!moduleSpecifier) continue;
    const named = decl.getNamedExports();
    const typeOnly = decl.isTypeOnly() || (named.length > 0 && named.every((item) => item.isTypeOnly() || symbolIsTypeOnly(item.getNameNode())));
    recordDependency(
      decl.getModuleSpecifierValue() as string,
      're-export',
      typeOnly,
      moduleSpecifier,
      decl.getModuleSpecifierSourceFile(),
      decl.getStartLineNumber(),
    );
  }

  // ts-morph no ofrece getModuleSpecifierSourceFile para llamadas; usamos el
  // resolvedor oficial de TypeScript con las mismas opciones del proyecto.
  for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const found = callSpecifier(call);
    if (!found) continue;
    if (found.unanalyzable) {
      dependencies.push({ specifier: found.specifier, kind: found.kind, typeOnly: false,
        external: false, resolved: false, unanalyzable: true,
        ...sourceFile.getLineAndColumnAtPos(call.getStart()) });
      continue;
    }
    const resolved = ts.resolveModuleName(
      found.specifier,
      sourceFile.getFilePath(),
      project.getCompilerOptions(),
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    const resolvedSource = resolved ? project.getSourceFile(resolved) : undefined;
    recordDependency(found.specifier, found.kind, false, call.getArguments()[0], resolvedSource);
  }

  return hasSuppressions
    ? { internal, external, dependencies, suppressions }
    : { internal, external, dependencies };
}

function withSuppressions(facts: Fact[], sf: SourceFile): CodeFact[] {
  const ignores = parseIgnoreDirectives(sf.getFullText());
  return facts.map((fact) => {
    const suppressedRules = [...ignores.fileRules, ...(ignores.lineRules.get(fact.line) ?? [])];
    return suppressedRules.length ? { ...fact, suppressedRules } : fact;
  });
}

export function buildGraph(root: string, config: AutopsiaConfig, tsconfigPath?: string): FileNode[] {
  const ignore = [...DEFAULT_IGNORE, ...(config.ignore ?? [])];

  // Usar el tsconfig del proyecto analizado (si existe) para que ts-morph
  // resuelva sus path aliases (p. ej. "@/*": ["src/*"]).
  const loaded = loadTsconfig(root, tsconfigPath);
  const project = new Project({ compilerOptions: loaded.options, skipAddingFilesFromTsConfig: true });

  project.addSourceFilesAtPaths([
    path.join(root, '**/*.ts'),
    path.join(root, '**/*.tsx'),
    `!${path.join(root, '**/node_modules/**')}`,
    `!${path.join(root, '**/*.d.ts')}`,
  ]);
  const javascript = new Set(inventorySources(root, config).javascript);
  for (const file of javascript) project.addSourceFileAtPathIfExists(path.join(root, file));

  const sources = project.getSourceFiles()
    .map((source) => ({ source, path: path.relative(root, source.getFilePath()) }))
    // Un import puede arrastrar JavaScript que el inventario dejó fuera.
    .filter(({ path: rel }) => !isIgnored(rel, ignore) && (/\.tsx?$/i.test(rel) || javascript.has(rel.replace(/\\/g, '/'))));
  const duplicates = duplicateFunctionFacts(sources);
  const runtimeOf = createPlatformResolver(root, config);
  const nodes: FileNode[] = [];

  for (const { source: sf, path: rel } of sources) {

    const { internal, external, dependencies, suppressions } = resolveDependencies(sf, root);

    const layer = classifyFile(rel, config);
    const node: FileNode = {
      path: rel,
      layer,
      internalImports: internal.filter((i) => !i.typeOnly).map((i) => i.resolved),
      typeOnlyImports: internal.filter((i) => i.typeOnly).map((i) => i.resolved),
      externalImports: external,
      dependencies,
    };
    if (suppressions) node.suppressions = suppressions;
    const isDomain = layer !== null && roleOf(layer) === 'domain';
    const facts = [...collectCodeFacts(sf, config.limits, { ...runtimeOf(rel), domain: isDomain }), ...(duplicates.get(rel) ?? [])];
    if (facts.length > 0) node.codeFacts = withSuppressions(facts, sf);
    nodes.push(node);
  }

  return nodes.sort((a, b) => a.path.localeCompare(b.path));
}
