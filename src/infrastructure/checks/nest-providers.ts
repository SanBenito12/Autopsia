import { ClassDeclaration, Node, ParameterDeclaration, SourceFile, SyntaxKind } from 'ts-morph';
import { classBehind, definitionsOf, Fact, nodesOf } from './ast';

/** Un módulo de Nest, tal como está escrito en su `@Module`. */
interface NestModule {
  node: ClassDeclaration;
  controllers: ClassDeclaration[];
  /** Clases que crea; las que se dan con `{ provide }` no traen constructor propio que mirar. */
  created: ClassDeclaration[];
  provided: Set<ClassDeclaration>;
  imports: ClassDeclaration[];
  exports: ClassDeclaration[];
  isGlobal: boolean;
  /** Alguna lista se calcula, o importa un módulo que se arma al ejecutar: no se puede afirmar que falte algo. */
  isOpen: boolean;
}

type Listed = { target?: ClassDeclaration; isDirect: boolean; isUnknown: boolean };
const UNKNOWN: Listed = { isDirect: false, isUnknown: true };

function classNamed(node: Node | undefined): ClassDeclaration | undefined {
  return node ? definitionsOf(node).find(Node.isClassDeclaration) : undefined;
}
const isProjects = (node: ClassDeclaration): boolean => !node.getSourceFile().isInNodeModules() && !node.getSourceFile().isDeclarationFile();
const comesFromPackage = (node: Node): boolean => definitionsOf(node).length > 0 && !definitionsOf(node).some((definition) => {
  const sf = definition.getSourceFile();
  return !sf.isInNodeModules() && !sf.isDeclarationFile() && !Node.isImportSpecifier(definition) && !Node.isImportClause(definition);
});

/** `UsersService`, `forwardRef(() => UsersModule)`, `{ provide: UsersService, … }` o `ConfigModule.forRoot()`. */
function read(item: Node): Listed {
  if (Node.isIdentifier(item)) {
    const target = classNamed(item);
    return target ? { target, isDirect: true, isUnknown: false } : { isDirect: false, isUnknown: !comesFromPackage(item) };
  }
  if (Node.isObjectLiteralExpression(item)) {
    const provide = item.getProperty('provide');
    const token = Node.isPropertyAssignment(provide) ? provide.getInitializer() : undefined;
    return { target: classNamed(token), isDirect: false, isUnknown: !token };
  }
  if (!Node.isCallExpression(item)) return UNKNOWN;
  const callee = item.getExpression();
  const [argument] = item.getArguments();
  if (callee.getText() === 'forwardRef' && Node.isArrowFunction(argument)) return read(argument.getBody());
  const owner = Node.isPropertyAccessExpression(callee) ? callee.getExpression() : callee;
  const made = classNamed(owner);
  return { isDirect: false, isUnknown: made ? isProjects(made) : !comesFromPackage(owner) };
}

function moduleFrom(node: ClassDeclaration): NestModule | undefined {
  const decorator = node.getDecorator('Module');
  const [options] = decorator?.getArguments() ?? [];
  if (!decorator || !Node.isObjectLiteralExpression(options)) return undefined;
  let isOpen = options.getProperties().some((property) => !Node.isPropertyAssignment(property)) || node.getStaticMethods().length > 0;
  const list = (name: string): Listed[] => {
    const property = options.getProperty(name);
    const value = Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
    if (!value) return [];
    const items = Node.isArrayLiteralExpression(value) ? value.getElements().map(read) : [UNKNOWN];
    isOpen ||= items.some((item) => item.isUnknown);
    return items;
  };
  const targets = (items: Listed[]): ClassDeclaration[] => items.flatMap((item) => item.target ?? []);
  const providers = list('providers');
  const [controllers, imports, exports] = ['controllers', 'imports', 'exports'].map((name) => targets(list(name)));
  return {
    node, controllers, imports, exports,
    created: targets(providers.filter((item) => item.isDirect)),
    provided: new Set(targets(providers)),
    isGlobal: node.getDecorator('Global') !== undefined,
    isOpen,
  };
}

type Modules = Map<ClassDeclaration, NestModule>;

/** Lo que un módulo ofrece a quien lo importa, también lo que reexporta de otros. `undefined`: no se sabe. */
function offeredBy(module: NestModule | undefined, modules: Modules, seen = new Set<NestModule>()): Set<ClassDeclaration> | undefined {
  if (!module || module.isOpen) return undefined;
  const offered = new Set<ClassDeclaration>();
  if (seen.has(module)) return offered;
  seen.add(module);
  for (const item of module.exports) {
    if (!item.getDecorator('Module')) { offered.add(item); continue; }
    const inner = offeredBy(modules.get(item), modules, seen);
    if (!inner) return undefined;
    for (const service of inner) offered.add(service);
  }
  return offered;
}

/** Todo lo que puede pedir una clase de este módulo. `undefined`: hay algo que no se puede seguir. */
function reachableFrom(module: NestModule, modules: Modules): Set<ClassDeclaration> | undefined {
  if (module.isOpen) return undefined;
  const reachable = new Set(module.provided);
  const imported = module.imports.filter(isProjects).map((item) => modules.get(item));
  for (const source of [...imported, ...[...modules.values()].filter((other) => other.isGlobal)]) {
    const offered = offeredBy(source, modules);
    if (!offered) return undefined;
    for (const service of offered) reachable.add(service);
  }
  return reachable;
}

/** Servicio del proyecto que Nest tiene que entregar. Con `@Inject()` o `@Optional()` manda el decorador. */
function askedBy(parameter: ParameterDeclaration): ClassDeclaration | undefined {
  if (parameter.getDecorators().length > 0) return undefined;
  const service = classBehind(parameter.getType());
  return service && isProjects(service) && service.getDecorator('Injectable') ? service : undefined;
}

interface Source { path: string; source: SourceFile }

/** Clases que piden un servicio que su módulo no tiene: Nest se detiene al arrancar. */
export function nestProviderFacts(sources: Source[]): Map<string, Fact[]> {
  const facts = new Map<string, Fact[]>();
  const classes = sources.filter(({ source }) => /@Module\s*\(/.test(source.getFullText())).flatMap(({ source }) => nodesOf(source, SyntaxKind.ClassDeclaration));
  const modules: Modules = new Map(classes.flatMap((node) => { const module = moduleFrom(node); return module ? [[node, module] as const] : []; }));
  const pathOf = new Map(sources.map(({ path: file, source }) => [source.getFilePath() as string, file]));
  for (const module of modules.values()) {
    const reachable = reachableFrom(module, modules);
    if (!reachable) continue;
    for (const consumer of new Set([...module.controllers, ...module.created].filter(isProjects))) {
      const missing = consumer.getConstructors().flatMap((constructor) => constructor.getParameters())
        .flatMap((parameter) => { const service = askedBy(parameter); return service && !reachable.has(service) ? [{ parameter, service }] : []; });
      const file = pathOf.get(consumer.getSourceFile().getFilePath());
      if (!file || missing.length === 0) continue;
      facts.set(file, [...(facts.get(file) ?? []), ...missing.map(({ parameter, service }): Fact => ({
        kind: 'unprovided-service', line: parameter.getStartLineNumber(), params: { p0: service.getName() ?? '', p1: module.node.getName() ?? '' },
      }))]);
    }
  }
  return facts;
}
