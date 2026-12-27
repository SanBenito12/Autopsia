import { ClassDeclaration, Decorator, MethodDeclaration, Node, ObjectLiteralExpression, ParameterDeclaration, SourceFile, SyntaxKind } from 'ts-morph';
import { joinPath } from '../../domain/rules/route-path';
import { InputSource, MountEvidence, NestEvidence, RouteEvidence } from '../../domain/types';
import { classBehind, classId, nodesOf } from '../checks/ast';
import { definitionOf, functionFrom, literalOf } from './router';

/** La aplicación, con su prefijo global; de ella cuelga lo que no declara versión propia. */
const APP = 'nest';
const DEFAULT_VERSION = 'nest:default-version';
const ROOT = 'nest:root';

const VERBS: Record<string, string> = {
  Get: 'GET', Post: 'POST', Put: 'PUT', Patch: 'PATCH', Delete: 'DELETE', All: 'ALL', Options: 'OPTIONS', Head: 'HEAD', Search: 'SEARCH',
};
const INPUTS: Record<string, InputSource> = { Body: 'body', Query: 'query', Param: 'params' };
/** Limitar cuántas peticiones llegan no es comprobar quién las hace. */
const LIMITER = /throttl|rate_?limit/i;
const PUBLIC = /public|anonymous|skip_?(auth|jwt)|no_?auth|without_?auth/i;
const MAX_DEPTH = 3;

const objectArgument = (decorator: Decorator): ObjectLiteralExpression | undefined => {
  const [argument] = decorator.getArguments();
  return Node.isObjectLiteralExpression(argument) ? argument : undefined;
};

function valueOf(object: ObjectLiteralExpression | undefined, name: string): Node | undefined {
  const property = object?.getProperty(name);
  return Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
}

/** `'users'`, `['users', 'people']` o nada, que es la raíz. */
function literalsOf(node: Node | undefined): string[] {
  if (Node.isArrayLiteralExpression(node)) return node.getElements().flatMap((element) => literalOf(element) ?? []);
  return [literalOf(node) ?? ''];
}

/** Lo que declara un decorador, también si es propio y reúne otros con `applyDecorators`. */
interface Meaning {
  guards: string[];
  isPublic: boolean;
  hasPipe: boolean;
}

const NOTHING: Meaning = { guards: [], isPublic: false, hasPipe: false };
const join = (meanings: Meaning[]): Meaning => ({
  guards: meanings.flatMap(({ guards }) => guards),
  isPublic: meanings.some(({ isPublic }) => isPublic),
  hasPipe: meanings.some(({ hasPipe }) => hasPipe),
});

function meaningOf(name: string, args: Node[], callee: Node | undefined, depth = 0): Meaning {
  if (name === 'UseGuards') return { ...NOTHING, guards: args.map((argument) => argument.getText()).filter((guard) => !LIMITER.test(guard)) };
  if (name === 'UsePipes') return { ...NOTHING, hasPipe: true };
  if (name === 'SetMetadata') return { ...NOTHING, isPublic: PUBLIC.test(args[0]?.getText() ?? '') && args[1]?.getText() !== 'false' };
  if (PUBLIC.test(name)) return { ...NOTHING, isPublic: true };
  const custom = depth < MAX_DEPTH ? functionFrom(definitionOf(callee)) : undefined;
  if (!custom) return NOTHING;
  return join(custom.getDescendantsOfKind(SyntaxKind.CallExpression)
    .map((call) => meaningOf(call.getExpression().getText(), call.getArguments(), call.getExpression(), depth + 1)));
}

const calleeOf = (decorator: Decorator): Node | undefined => decorator.getCallExpression()?.getExpression() ?? decorator.getNameNode();
const meaningOfAll = (decorators: Decorator[]): Meaning =>
  join(decorators.map((decorator) => meaningOf(decorator.getName(), decorator.getArguments(), calleeOf(decorator))));

const isDecorated = (node: ClassDeclaration): boolean =>
  node.getProperties().some((property) => property.getDecorators().length > 0);

/** Un DTO es una clase con reglas propias, heredadas o creadas a partir de otra. Una interfaz desaparece al compilar. */
function describesInput(parameter: ParameterDeclaration): boolean {
  let dto = classBehind(parameter.getType());
  for (let depth = 0; dto && depth < MAX_DEPTH; depth++) {
    const base = dto.getExtends()?.getExpression();
    if (isDecorated(dto) || dto.getProperties().length === 0 && !base || Node.isCallExpression(base)) return true;
    dto = dto.getBaseClass();
  }
  return false;
}

interface Received {
  unvalidated: InputSource[];
  /** Descritos con un DTO: solo se comprueban si la app tiene un ValidationPipe. */
  described: InputSource[];
}

function receivedBy(method: MethodDeclaration): Received {
  const received: Received = { unvalidated: [], described: [] };
  for (const parameter of method.getParameters()) {
    for (const decorator of parameter.getDecorators()) {
      const source = INPUTS[decorator.getName()];
      const args = decorator.getArguments();
      const hasPipe = args.some((argument, index) => index > 0 || literalOf(argument) === undefined);
      if (!source || hasPipe) continue;
      (args.length === 0 && describesInput(parameter) ? received.described : received.unvalidated).push(source);
    }
  }
  return received;
}

const unique = <T>(items: T[]): T[] => [...new Set(items)];

interface Controller {
  prefixes: string[];
  version?: string;
  meaning: Meaning;
}

function controllerOf(node: ClassDeclaration): Controller | undefined {
  const decorator = node.getDecorator('Controller');
  if (!decorator) return undefined;
  const options = objectArgument(decorator);
  return {
    prefixes: literalsOf(options ? valueOf(options, 'path') : decorator.getArguments()[0]),
    version: versionIn(node.getDecorators()) ?? versionFrom(valueOf(options, 'version')),
    meaning: meaningOfAll(node.getDecorators()),
  };
}

/** `VERSION_NEUTRAL` es una ruta sin versión: cadena vacía. */
function versionFrom(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  const [first] = Node.isArrayLiteralExpression(node) ? node.getElements() : [node];
  return literalOf(first) ?? (/VERSION_NEUTRAL/.test(first?.getText() ?? '') ? '' : undefined);
}
const versionIn = (decorators: Decorator[]): string | undefined =>
  versionFrom(decorators.find((decorator) => decorator.getName() === 'Version')?.getArguments()[0]);

const USES_CALLER = /\breq(uest)?\.(user|auth|session)\b/;
const CALLER_PARAMETER = /user|session|auth|jwt|token/i;

function readsCaller(method: MethodDeclaration): boolean {
  return USES_CALLER.test(method.getBodyText() ?? '') ||
    method.getParameters().some((parameter) => parameter.getDecorators().some((decorator) => !(decorator.getName() in INPUTS) && CALLER_PARAMETER.test(decorator.getName())));
}

function routesOf(method: MethodDeclaration, controller: Controller): RouteEvidence[] {
  const decorators = method.getDecorators();
  const verb = decorators.find((decorator) => decorator.getName() in VERBS);
  if (!verb) return [];
  const own = meaningOfAll(decorators);
  const version = versionIn(decorators) ?? controller.version;
  const { unvalidated, described } = receivedBy(method);
  const hasPipe = own.hasPipe || controller.meaning.hasPipe;
  const names = [...controller.meaning.guards, ...own.guards];
  return controller.prefixes.flatMap((prefix) => literalsOf(verb.getArguments()[0]).map((written) => {
    const route = joinPath(version ? `v${version}` : '', prefix, written);
    return {
      router: version === undefined ? DEFAULT_VERSION : APP,
      method: VERBS[verb.getName()],
      path: route,
      line: verb.getStartLineNumber(),
      middleware: names.length > 0 ? [{ path: route, names }] : [],
      unvalidated: hasPipe ? [] : unique(unvalidated),
      ...(!hasPipe && described.length > 0 && { described: unique(described) }),
      ...((own.isPublic || controller.meaning.isPublic) && { isPublic: true }),
      ...(readsCaller(method) && { checksCaller: true }),
    };
  }));
}

const hasVerb = (method: MethodDeclaration): boolean => method.getDecorators().some((decorator) => decorator.getName() in VERBS);

const callsTo = (sf: SourceFile, method: string) => nodesOf(sf, SyntaxKind.CallExpression)
  .filter((call) => { const callee = call.getExpression(); return Node.isPropertyAccessExpression(callee) && callee.getName() === method; });

/** `setGlobalPrefix('api')` y `enableVersioning()`: lo que se antepone a todas las rutas. */
function mountsOf(sf: SourceFile): MountEvidence[] {
  // Un script que abre la app sin escuchar peticiones no publica ninguna ruta.
  if (!/\bNestFactory\b/.test(sf.getFullText()) || callsTo(sf, 'listen').length === 0) return [];
  const prefix = literalOf(callsTo(sf, 'setGlobalPrefix')[0]?.getArguments()[0]) ?? '';
  const versioning = callsTo(sf, 'enableVersioning')[0];
  const [argument] = versioning?.getArguments() ?? [];
  const options = Node.isObjectLiteralExpression(argument) ? argument : undefined;
  const isInUrl = !!versioning && !/HEADER|MEDIA_TYPE|CUSTOM/.test(valueOf(options, 'type')?.getText() ?? '');
  const version = isInUrl ? versionFrom(valueOf(options, 'defaultVersion')) : undefined;
  return [
    { router: ROOT, target: APP, path: joinPath(prefix), middleware: [] },
    { router: APP, target: DEFAULT_VERSION, path: version ? `/v${version}` : '/', middleware: [] },
  ];
}

const VALIDATION_PIPE = /ValidationPipe/;

/** Clases registradas para toda la app: `{ provide: APP_GUARD, useClass: JwtAuthGuard }`. */
const providedAs = (sf: SourceFile, token: string): string[] => nodesOf(sf, SyntaxKind.ObjectLiteralExpression)
  .filter((object) => valueOf(object, 'provide')?.getText() === token)
  .flatMap((object) => ['useClass', 'useExisting', 'useFactory', 'useValue'].flatMap((key) => valueOf(object, key)?.getText() ?? []));

const givenTo = (sf: SourceFile, method: string): string[] => callsTo(sf, method).flatMap((call) => call.getArguments()).map((argument) => argument.getText());

/** Controladores que apunta un módulo. `isOpen` si alguno no se puede seguir, por ejemplo una lista calculada. */
function registeredIn(sf: SourceFile, root: string): { registered: string[]; isOpen: boolean } {
  const lists = nodesOf(sf, SyntaxKind.PropertyAssignment).filter((property) => property.getName() === 'controllers').map((property) => property.getInitializer());
  const items = lists.flatMap((list) => Node.isArrayLiteralExpression(list) ? list.getElements() : [list]);
  const classes = items.map((item) => item && definitionOf(item));
  return {
    registered: classes.filter(Node.isClassDeclaration).map((node) => classId(node, root)),
    isOpen: classes.some((node) => !Node.isClassDeclaration(node)),
  };
}

/** DTOs que recibe la API en el cuerpo o en la consulta. */
const inputsOf = (sf: SourceFile, root: string): string[] => unique(sf.getClasses().filter((node) => node.getDecorator('Controller'))
  .flatMap((node) => node.getMethods()).flatMap((method) => method.getParameters())
  .filter((parameter) => parameter.getDecorators().some((decorator) => ['Body', 'Query'].includes(decorator.getName())))
  .flatMap((parameter) => { const dto = classBehind(parameter.getType()); return dto ? [classId(dto, root)] : []; }));

/** Lo que un archivo de Nest aporta a toda la aplicación. */
function evidenceOf(sf: SourceFile, root: string): NestEvidence | undefined {
  const text = sf.getFullText();
  const isModule = /@Module\s*\(/.test(text);
  if (!isModule && !/\bNestFactory\b|@Controller\s*\(/.test(text)) return undefined;
  const { registered, isOpen } = isModule ? registeredIn(sf, root) : { registered: [], isOpen: false };
  const guards = [...providedAs(sf, 'APP_GUARD'), ...givenTo(sf, 'useGlobalGuards')].filter((guard) => !LIMITER.test(guard));
  const pipes = [...providedAs(sf, 'APP_PIPE'), ...givenTo(sf, 'useGlobalPipes')];
  return {
    controllers: sf.getClasses().filter((node) => node.getDecorator('Controller') && !node.isAbstract() && node.getMethods().some(hasVerb))
      .map((node) => ({ id: classId(node, root), name: node.getName() ?? 'default', line: node.getStartLineNumber() })),
    registered,
    inputs: inputsOf(sf, root),
    ...(isModule && { isModule }),
    ...(isOpen && { isOpen }),
    ...(/\bforwardRef\s*\(/.test(text) && { usesForwardRef: true }),
    ...(guards.length > 0 && { guards }),
    ...(pipes.some((pipe) => VALIDATION_PIPE.test(pipe)) && { validates: true }),
  };
}

export interface NestLinks {
  routes: RouteEvidence[];
  mounts: MountEvidence[];
  nest?: NestEvidence;
}

/** Rutas de los controladores de NestJS y lo que la aplicación les aplica a todas. */
export function nestLinks(sf: SourceFile, root: string): NestLinks {
  if (!/@nestjs\//.test(sf.getFullText())) return { routes: [], mounts: [] };
  const routes = sf.getClasses().flatMap((node) => {
    const controller = controllerOf(node);
    return controller ? node.getMethods().flatMap((method) => routesOf(method, controller)) : [];
  });
  return { routes, mounts: mountsOf(sf), nest: evidenceOf(sf, root) };
}
