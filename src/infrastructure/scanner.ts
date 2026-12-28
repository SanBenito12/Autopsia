import { Project, SourceFile, ts } from 'ts-morph';
import * as fs from 'fs';
import * as path from 'path';
import { classifyFile } from '../domain/classifier';
import { parseIgnoreDirectives, rulesAtLine } from '../domain/ignores';
import { roleOf } from '../domain/layer-role';
import { AutopsiaConfig, CodeFact, FileNode } from '../domain/types';
import { Fact } from './checks/ast';
import { duplicateFunctionFacts } from './checks/duplicates';
import { astroFacts, clientBoundaryFacts } from './checks/client-boundary';
import { nestDtoFacts } from './checks/nest-dto';
import { nestProviderFacts } from './checks/nest-providers';
import { undeclaredPackageFacts } from './checks/undeclared-packages';
import { unusedExportFacts } from './checks/unused-exports';
import { markLoadTimeUses } from './imports/load-time';
import { AstroPage, parseAstro, virtualPath, writtenPath } from './astro';
import { resolveImports } from './imports/dependencies';
import { apiCalls } from './links/api-calls';
import { screenLinks } from './links/screens';
import { missingPermissionFacts, nativeSettings } from './native-settings';
import { createPlatformResolver, RuntimeContext } from './platform';
import { collectCodeFacts } from './quality';
import { routeEvidence } from './routes/evidence';
import { NestLinks } from './routes/nest';
import { Inventory, inventorySources } from './source-files';
import { analyzeTests } from './tests';
import { loadTsconfig } from './tsconfig';

interface Source {
  path: string;
  source: SourceFile;
  local?: FileNode;
  astro?: AstroPage;
}

function withSuppressions(facts: Fact[], sf: SourceFile): CodeFact[] {
  const ignores = parseIgnoreDirectives(sf.getFullText());
  return facts.map((fact) => {
    const suppressedRules = rulesAtLine(ignores, fact.line);
    return suppressedRules.length > 0 ? { ...fact, suppressedRules } : fact;
  });
}

type Links = Pick<FileNode, 'routes' | 'mounts' | 'nest' | 'apiCalls' | 'screens'>;

/** Lo que el archivo ofrece a otros o pide de ellos: rutas, peticiones y pantallas. */
function linksOf(sf: SourceFile, root: string, { platform, serves }: RuntimeContext): Links {
  const { routes, mounts, nest }: NestLinks = serves ? routeEvidence(sf, root) : { routes: [], mounts: [] };
  const calls = platform === 'node' ? [] : apiCalls(sf);
  const screens = platform === 'react-native' ? screenLinks(sf, root) : undefined;
  if (routes.length + mounts.length + calls.length === 0 && !screens && !nest) return {};
  const ignores = parseIgnoreDirectives(sf.getFullText());
  const suppressible = <T extends { line: number }>(entry: T) => ({ ...entry, suppressedRules: rulesAtLine(ignores, entry.line) });
  return {
    ...(routes.length + mounts.length > 0 && { routes: routes.map(suppressible), mounts }),
    ...(nest && { nest: { ...nest, controllers: nest.controllers.map(suppressible) } }),
    ...(calls.length > 0 && { apiCalls: calls.map(suppressible) }),
    ...(screens && { screens: { ...screens, visited: screens.visited.map(suppressible) } }),
  };
}

function examine({ source, path: file }: Source, config: AutopsiaConfig, root: string, context: RuntimeContext): FileNode {
  const layer = classifyFile(file, config);
  const domain = layer !== null && roleOf(layer) === 'domain';
  const facts = collectCodeFacts(source, config.limits, { ...context, domain, file });
  return {
    path: file, layer, ...resolveImports(source, root),
    ...(facts.length > 0 && { codeFacts: withSuppressions(facts, source) }),
    ...linksOf(source, root, { ...context, serves: context.serves || !!config.contracts?.length }),
  };
}

/** Módulos que el proyecto declara a mano en sus .d.ts: no hace falta instalarlos. */
const ambientModules = (root: string, declarations: string[]): string =>
  declarations.filter((file) => file.endsWith('.ts')).map((file) => fs.readFileSync(path.join(root, file), 'utf8')).filter((text) => /declare module/.test(text)).join('\n');

/** Lo que depende de varios archivos a la vez nunca se guarda con los hechos locales. */
function assemble(sources: Source[], root: string, config: AutopsiaConfig, declarations: string[]): FileNode[] {
  const duplicates = duplicateFunctionFacts(sources);
  const runtimeOf = createPlatformResolver(root, config);
  const examined = sources.map((entry) => ({
    path: entry.path, source: entry.source, astro: entry.astro, node: entry.local ??= examine(entry, config, root, runtimeOf(entry.path)),
  }));
  const unused = config.rules?.['unused-export'] === 'off' ? new Map<string, Fact[]>() : unusedExportFacts(examined, root);
  const nodes = examined.map(({ node }) => node);
  markLoadTimeUses(examined);
  const shared = [duplicates, unused, undeclaredPackageFacts(nodes, root, ambientModules(root, declarations)), missingPermissionFacts(nodes, root), nestDtoFacts(examined, root), nestProviderFacts(examined), clientBoundaryFacts(examined, root), astroFacts(examined)];
  return examined.map(({ path: file, source, node }) => {
    const extra = shared.flatMap((facts) => facts.get(file) ?? []);
    if (extra.length === 0) return node;
    return { ...node, codeFacts: [...(node.codeFacts ?? []), ...withSuppressions(extra, source)] };
  });
}

function loadSources(project: Project, root: string, inventory: Inventory): Source[] {
  const sources: Source[] = [];
  for (const file of inventory.astro) {
    const astro = parseAstro(fs.readFileSync(path.join(root, file), 'utf8'));
    const source = project.createSourceFile(virtualPath(path.join(root, file)), astro.code, { overwrite: true });
    sources.push({ path: path.normalize(file), source, astro });
  }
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

/** Rutas de un backend que vive en otra carpeta; de él no interesa nada más. */
export function readRoutes(root: string): FileNode[] {
  const input = inputs(root, { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] });
  return load(input).map(({ path: file, source }) => ({
    path: file, layer: null, internalImports: [], externalImports: [], typeOnlyImports: [], ...routeEvidence(source, root),
  }));
}

/** Tests y ajustes nativos: pueden tener hallazgos, pero no pertenecen a ninguna capa. */
const outsideGraph = (root: string, config: AutopsiaConfig, graph: FileNode[]): FileNode[] =>
  [...analyzeTests(root, config), ...nativeSettings(graph.map((node) => node.path), root)];

export function analyze(root: string, config: AutopsiaConfig, tsconfig?: string) {
  const input = inputs(root, config, tsconfig);
  const graph = assemble(load(input), root, config, input.inventory.auxiliary);
  return { graph, outside: outsideGraph(root, config, graph), inventory: input.inventory, issues: input.issues };
}

export function buildGraph(root: string, config: AutopsiaConfig, tsconfig?: string): FileNode[] {
  const input = inputs(root, config, tsconfig);
  return assemble(load(input), root, config, input.inventory.auxiliary);
}

const importsOf = ({ local }: Source): string[] => local ? [...local.internalImports, ...local.typeOnlyImports] : [];

/** Quien usa una interfaz o un contexto no importa a quien le da valor, pero su resultado depende de él. */
const contractsOf = (entry: Source): string[] => /\bimplements\b|\.Provider\b/.test(entry.source.getFullText()) ? importsOf(entry) : [];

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
  const contracts = new Map(sources.map((source) => [source.path, contractsOf(source)]));
  for (const file of changed) {
    for (const related of [...(incoming.get(file) ?? []), ...(contracts.get(file) ?? [])]) changed.add(related);
  }
  // Lo que hace un componente también depende de lo que le pasa quien lo usa.
  const received = new Set(sources.filter(({ path: file }) => changed.has(file)).flatMap(importsOf));
  for (const entry of sources) if (changed.has(entry.path) || received.has(entry.path)) entry.local = undefined;
}

function affectsGlobals(source: SourceFile): boolean {
  return !ts.isExternalModule(source.compilerNode) || source.compilerNode.referencedFiles.length > 0 ||
    source.compilerNode.typeReferenceDirectives.length > 0 ||
    /\bdeclare\s+(global|module)\b/.test(source.getFullText());
}

/** Comprobar los contenidos evita depender de marcas de tiempo o de que fs.watch entregue cada evento. */
function refresh(sources: Source[]): boolean {
  const changed = new Set<string>();
  for (const entry of sources) {
    const { source, path: file } = entry;
    const written = fs.readFileSync(writtenPath(source.getFilePath()), 'utf8').replace(/^\uFEFF/, '');
    if (entry.astro) entry.astro = parseAstro(written);
    const text = entry.astro?.code ?? written;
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
    const graph = assemble(sources, root, config, input.inventory.auxiliary);
    if (valid && input.inventory.reliable) previous = { key, sources, dependencies: dependencies(sources) };
    return { graph: structuredClone(graph), outside: outsideGraph(root, config, graph), inventory: input.inventory, issues: input.issues };
  }
  return {
    analyze: incremental,
    clear() { previous = undefined; reused = 0; },
    get reused() { return reused; },
  };
}
