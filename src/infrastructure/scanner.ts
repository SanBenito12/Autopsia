import { Project, SourceFile, ts } from 'ts-morph';
import * as fs from 'fs';
import * as path from 'path';
import { classifyFile } from '../domain/classifier';
import { parseIgnoreDirectives, rulesAtLine } from '../domain/ignores';
import { roleOf } from '../domain/layer-role';
import { AutopsiaConfig, CodeFact, FileNode } from '../domain/types';
import { Fact } from './checks/ast';
import { duplicateFunctionFacts } from './checks/duplicates';
import { unusedExportFacts } from './checks/unused-exports';
import { resolveImports } from './imports/dependencies';
import { createPlatformResolver, RuntimeContext } from './platform';
import { collectCodeFacts } from './quality';
import { routeEvidence } from './routes/evidence';
import { Inventory, inventorySources } from './source-files';
import { analyzeTests } from './tests';
import { loadTsconfig } from './tsconfig';

interface Source {
  path: string;
  source: SourceFile;
  local?: FileNode;
}

function withSuppressions(facts: Fact[], sf: SourceFile): CodeFact[] {
  const ignores = parseIgnoreDirectives(sf.getFullText());
  return facts.map((fact) => {
    const suppressedRules = rulesAtLine(ignores, fact.line);
    return suppressedRules.length > 0 ? { ...fact, suppressedRules } : fact;
  });
}

function withRouteSuppressions({ routes, mounts }: Required<Pick<FileNode, 'routes' | 'mounts'>>, sf: SourceFile) {
  if (routes.length + mounts.length === 0) return {};
  const ignores = parseIgnoreDirectives(sf.getFullText());
  return { routes: routes.map((route) => ({ ...route, suppressedRules: rulesAtLine(ignores, route.line) })), mounts };
}

function examine({ source, path: file }: Source, config: AutopsiaConfig, root: string, context: RuntimeContext): FileNode {
  const layer = classifyFile(file, config);
  const domain = layer !== null && roleOf(layer) === 'domain';
  const facts = collectCodeFacts(source, config.limits, { ...context, domain });
  return {
    path: file, layer, ...resolveImports(source, root),
    ...(facts.length > 0 && { codeFacts: withSuppressions(facts, source) }),
    ...(config.contracts?.length && withRouteSuppressions(routeEvidence(source, root), source)),
  };
}

/** Lo que depende de varios archivos a la vez nunca se guarda con los hechos locales. */
function assemble(sources: Source[], root: string, config: AutopsiaConfig): FileNode[] {
  const duplicates = duplicateFunctionFacts(sources);
  const runtimeOf = createPlatformResolver(root, config);
  const examined = sources.map((entry) => ({
    path: entry.path, source: entry.source, node: entry.local ??= examine(entry, config, root, runtimeOf(entry.path)),
  }));
  const unused = config.rules?.['unused-export'] === 'off' ? new Map<string, Fact[]>() : unusedExportFacts(examined, root);
  return examined.map(({ path: file, source, node }) => {
    const extra = [...(duplicates.get(file) ?? []), ...(unused.get(file) ?? [])];
    if (extra.length === 0) return node;
    return { ...node, codeFacts: [...(node.codeFacts ?? []), ...withSuppressions(extra, source)] };
  });
}

function loadSources(project: Project, root: string, inventory: Inventory): Source[] {
  const sources: Source[] = [];
  for (const file of [...inventory.typescript, ...inventory.javascript]) {
    const source = project.addSourceFileAtPathIfExists(path.join(root, file));
    if (!source) inventory.reliable = false;
    else sources.push({ path: path.normalize(file), source });
  }
  return sources.sort((a, b) => a.path.localeCompare(b.path));
}

function inputs(root: string, config: AutopsiaConfig, tsconfig?: string) {
  const inventory = inventorySources(root, config);
  const { options, issues } = loadTsconfig(root, tsconfig);
  return { root, config, inventory, options, issues };
}

type Inputs = ReturnType<typeof inputs>;

function load({ root, inventory, options }: Inputs) {
  const project = new Project({ compilerOptions: options, skipAddingFilesFromTsConfig: true });
  return loadSources(project, root, inventory);
}

export function analyze(root: string, config: AutopsiaConfig, tsconfig?: string) {
  const input = inputs(root, config, tsconfig);
  const graph = assemble(load(input), root, config);
  return { graph, tests: analyzeTests(root, config), inventory: input.inventory, issues: input.issues };
}

export function buildGraph(root: string, config: AutopsiaConfig, tsconfig?: string): FileNode[] {
  return assemble(load(inputs(root, config, tsconfig)), root, config);
}

/** Una importación de tipos también puede cambiar los hechos semánticos de sus consumidores. */
function invalidate(sources: Source[], changed: Set<string>): void {
  const incoming = new Map<string, string[]>();
  for (const { local, path: file } of sources) {
    if (!local) continue;
    for (const target of [...local.internalImports, ...(local.typeOnlyImports ?? [])]) {
      const users = incoming.get(target) ?? [];
      users.push(file);
      incoming.set(target, users);
    }
  }
  for (const file of changed) {
    for (const user of incoming.get(file) ?? []) changed.add(user);
  }
  for (const entry of sources) if (changed.has(entry.path)) entry.local = undefined;
}

function affectsGlobals(source: SourceFile): boolean {
  return !ts.isExternalModule(source.compilerNode) || source.compilerNode.referencedFiles.length > 0 ||
    source.compilerNode.typeReferenceDirectives.length > 0 ||
    /\bdeclare\s+(global|module)\b/.test(source.getFullText());
}

/** Comprobar los contenidos evita depender de marcas de tiempo o de que fs.watch entregue cada evento. */
function refresh(sources: Source[]): boolean {
  const changed = new Set<string>();
  for (const { source, path: file } of sources) {
    const text = fs.readFileSync(source.getFilePath(), 'utf8').replace(/^\uFEFF/, '');
    if (source.getFullText() === text) continue;
    if (affectsGlobals(source)) return false;
    source.replaceWithText(text);
    if (affectsGlobals(source)) return false;
    changed.add(file);
  }
  invalidate(sources, changed);
  return true;
}

function stamp(file: string) {
  const stat = fs.statSync(file, { throwIfNoEntry: false, bigint: true });
  return stat && [stat.size, stat.ctimeNs, stat.ino].join('/');
}

function signature({ root, config, options, inventory }: Inputs): string {
  const manifests = [...inventory.auxiliary, '../package.json', 'node_modules', 'node_modules/@types']
    .map(file => stamp(path.join(root, file)));
  return JSON.stringify([root, config, options, inventory, manifests]);
}

// El compilador también lee tipos, JSON y módulos fuera del inventario de reglas.
function dependencies(sources: Source[]) {
  const program = sources[0]?.source.getProject().getProgram().compilerObject;
  const included = new Set(sources.map(entry => entry.source.compilerNode));
  const files = new Map<string, string | undefined>();
  for (const file of program?.getSourceFiles() ?? []) {
    if (included.has(file) || program?.isSourceFileDefaultLibrary(file)) continue;
    files.set(file.fileName, stamp(file.fileName));
  }
  return files;
}

interface Snapshot {
  key: string;
  sources: Source[];
  dependencies: ReturnType<typeof dependencies>;
}

function current(snapshot: Snapshot) {
  for (const [file, stored] of snapshot.dependencies) {
    if (stored !== stamp(file)) return false;
  }
  return refresh(snapshot.sources);
}

/** Una sola sesión por consumidor. No se conservan referencias al devolver resultados editables. */
export function createGraphSession() {
  let previous: Snapshot | undefined;
  let reused = 0;
  function incremental(root: string, config: AutopsiaConfig, tsconfig?: string) {
    const input = inputs(root, config, tsconfig);
    const key = signature(input);
    const cached = previous;
    previous = undefined;
    const valid = input.inventory.reliable && !input.issues.length;
    const sources = valid && cached?.key === key && current(cached) ? cached.sources : load(input);
    reused = sources.filter(entry => entry.local).length;
    const graph = assemble(sources, root, config);
    if (valid && input.inventory.reliable) previous = { key, sources, dependencies: dependencies(sources) };
    return { graph: structuredClone(graph), tests: analyzeTests(root, config), inventory: input.inventory, issues: input.issues };
  }
  return {
    analyze: incremental,
    clear() { previous = undefined; reused = 0; },
    get reused() { return reused; },
  };
}
