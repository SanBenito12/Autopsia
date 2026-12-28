import { CallExpression, Node, ObjectLiteralExpression, SourceFile, SyntaxKind } from 'ts-morph';
import { GUARD_NAME } from '../../domain/rules/open-routes';
import { joinPath, matchesPath } from '../../domain/rules/route-path';
import { InputSource, MiddlewareUse, MountEvidence, RouteEvidence } from '../../domain/types';
import { FunctionNode, isFunctionNode, nodesOf, shorten } from '../checks/ast';
import { fileRoutes } from './file-routes';
import { inputsOf } from './inputs';
import { middlewareNames, validatedBy } from './middleware';
import { NestLinks, nestLinks } from './nest';
import { definitionOf, Framework, functionFrom, literalOf, resolveRouter, Router, routerId, unwrap } from './router';

const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all', 'options', 'head']);
const REGISTRARS = new Set([...VERBS, 'on', 'use', 'route', 'openapi']);
/** Sin nada de esto en el texto no puede haber rutas: evita preguntar al compilador en vano. */
const MENTIONS_ROUTER = /hono|express|router|createApp|OpenAPI/i;
const MAX_DEPTH = 5;
const INPUTS: InputSource[] = ['body', 'query', 'params'];

/** `app.post('/users', …)` ya resuelto a su router. */
interface Registration {
  call: CallExpression;
  method: string;
  router: Router;
  args: Node[];
}

/** Lo que cubre un `use()`, con los nodos para saber qué valida. */
interface Layer extends MiddlewareUse {
  nodes: Node[];
}

interface RouteShape {
  method: string;
  path: string;
  handlers: Node[];
  /** Entradas que el contrato OpenAPI de la ruta ya valida. */
  covered: InputSource[];
  /** Texto escrito, antes de quitarle las expresiones: `/:id{[0-9]+}` */
  written: string;
}

function registrationsIn(scope: Node, calls: CallExpression[]): Registration[] {
  return calls.flatMap((call) => {
    const callee = call.getExpression();
    if (!Node.isPropertyAccessExpression(callee) || !REGISTRARS.has(callee.getName()) || call.getArguments().length === 0) return [];
    const router = resolveRouter(callee.getExpression());
    return router ? [{ call, method: callee.getName(), router, args: call.getArguments() }] : [];
  }).filter(({ call }) => call.getSourceFile() === scope.getSourceFile());
}

/** Los corchetes de OpenAPI y las expresiones de Hono se igualan a `:id`. */
const cleanPath = (path: string): string => path.replace(/\/\{(\w+)\}/g, '/:$1').replace(/(:\w+)(\{[^}]*\}|\?)/g, '$1');
const pathOf = (node: Node | undefined): string => cleanPath(literalOf(node) ?? `/${shorten(node?.getText() ?? '')}`);

/** `use('/x', …)` en Express cubre también lo que cuelga de `/x`; en Hono hay que pedirlo con `*`. */
function layerOf({ router, args }: Registration): Layer {
  const scope = literalOf(args[0]);
  const nodes = scope === undefined ? args : args.slice(1);
  const path = router.framework === 'express' ? `${scope ?? ''}/*` : scope ?? '*';
  return { path: joinPath(router.base, path), names: nodes.flatMap(middlewareNames), nodes };
}

/** Router que monta esta llamada, si es que monta alguno. */
function mountedBy({ method, router, args }: Registration): Router[] {
  if (method !== 'route' && !(method === 'use' && router.framework === 'express')) return [];
  const last = args[args.length - 1];
  const direct = resolveRouter(last);
  return direct ? [direct] : listItems(last).flatMap((item) => resolveRouter(item) ?? []);
}

/** `routes.forEach((route) => app.route('/', route))`: los elementos de la lista recorrida. */
function listItems(node: Node): Node[] {
  const parameter = definitionOf(node);
  const loop = Node.isParameterDeclaration(parameter) ? parameter.getParent().getParent() : undefined;
  const callee = Node.isCallExpression(loop) ? loop.getExpression() : undefined;
  if (!Node.isPropertyAccessExpression(callee)) return [];
  const list = definitionOf(callee.getExpression());
  const value = Node.isVariableDeclaration(list) ? unwrap(list.getInitializer()) : undefined;
  return Node.isArrayLiteralExpression(value) ? value.getElements() : [];
}

const isSame = (a: Router, b: Router): boolean => a.owner === b.owner;

const middlewareIn = (scope: Node): Registration[] =>
  registrationsIn(scope, scope.getDescendantsOfKind(SyntaxKind.CallExpression)).filter(isMiddleware);

/** En Hono, el middleware de un router montado antes en la misma ruta también alcanza a los siguientes. */
function layersOfMounted(entry: Registration): Layer[] {
  const prefix = joinPath(entry.router.base, literalOf(entry.args[0]) ?? '/');
  return mountedBy(entry).flatMap((target) => middlewareIn(target.owner.getSourceFile())
    .filter(({ router }) => isSame(router, target)).map(layerOf).map((layer) => ({ ...layer, path: joinPath(prefix, layer.path) })));
}

/** Middleware registrado antes que la llamada; el de la fábrica del router va primero. */
function layersBefore({ call, router }: Registration, all: Registration[]): Layer[] {
  const { factory, owner } = router;
  const isElsewhere = owner.getSourceFile() !== call.getSourceFile();
  const outside = [factory, isElsewhere ? owner.getSourceFile() : undefined].flatMap((scope) => scope ? middlewareIn(scope) : []);
  const inside = all.filter((other) => isSame(other.router, router) && other.call.getEnd() < call.getEnd());
  return [
    ...outside.map(layerOf),
    ...inside.flatMap((other) => isMiddleware(other) ? [layerOf(other)] : layersOfMounted(other)),
  ];
}

const isMiddleware = (entry: Registration): boolean => entry.method === 'use' && mountedBy(entry).length === 0;

function objectFrom(node: Node | undefined): ObjectLiteralExpression | undefined {
  const value = unwrap(node);
  if (Node.isObjectLiteralExpression(value)) return value;
  if (Node.isCallExpression(value)) return objectFrom(value.getArguments()[0]);
  const definition = definitionOf(value);
  return Node.isVariableDeclaration(definition) ? objectFrom(definition.getInitializer()) : undefined;
}

function property(object: ObjectLiteralExpression | undefined, name: string): Node | undefined {
  const found = object?.getProperty(name);
  return Node.isPropertyAssignment(found) ? found.getInitializer() : undefined;
}

/** `app.openapi(createRoute({ method, path, request }), handler)` */
function openApiShape(args: Node[]): RouteShape {
  const definition = objectFrom(args[0]);
  const request = objectFrom(property(definition, 'request'));
  const middleware = property(definition, 'middleware');
  return {
    method: (literalOf(property(definition, 'method')) ?? 'all').toUpperCase(),
    path: pathOf(property(definition, 'path') ?? args[0]),
    handlers: [...(middleware ? [middleware] : []), ...args.slice(1)],
    covered: INPUTS.filter((source) => request?.getProperty(source)),
    written: '',
  };
}

function shapeOf({ method, args }: Registration): RouteShape | undefined {
  if (method === 'openapi') return openApiShape(args);
  const verb = method === 'on' ? args[0] : undefined;
  const [path, ...handlers] = verb ? args.slice(1) : args;
  // app.get('env') lee un ajuste de Express; una ruta siempre trae quien la atienda.
  if (handlers.length === 0) return undefined;
  return { method: (verb ? literalOf(verb) ?? 'on' : method).toUpperCase(), path: pathOf(path), handlers, covered: [], written: literalOf(path) ?? '' };
}

/** Funciones que atienden la ruta, también envueltas: `asyncHandler(fn)`, `...createHandlers(fn)`. */
function functionsFrom(node: Node | undefined, depth = 0): FunctionNode[] {
  const value = Node.isSpreadElement(node) ? node.getExpression() : unwrap(node);
  if (!value || depth > MAX_DEPTH) return [];
  if (isFunctionNode(value)) return [value];
  const inside = (parts: (Node | undefined)[]) => parts.flatMap((part) => functionsFrom(part, depth + 1));
  if (Node.isArrayLiteralExpression(value)) return inside(value.getElements());
  if (Node.isCallExpression(value)) {
    const callee = value.getExpression();
    const isBind = Node.isPropertyAccessExpression(callee) && callee.getName() === 'bind';
    return isBind ? inside([callee.getExpression()]) : inside(value.getArguments());
  }
  const definition = definitionOf(value);
  const direct = functionFrom(definition);
  if (direct) return [direct];
  return Node.isVariableDeclaration(definition) ? functionsFrom(definition.getInitializer(), depth + 1) : [];
}

function unvalidatedIn(handlers: Node[], framework: Framework, covered: InputSource[]): InputSource[] {
  const inputs = handlers.flatMap((handler) => functionsFrom(handler)).map((fn) => inputsOf({ fn, framework, param: 0 }));
  return INPUTS.filter((source) => !covered.includes(source) &&
    inputs.some(({ raw }) => raw.has(source)) && !inputs.some(({ checked }) => checked.has(source)));
}

/** `c.get('user')`, `req.user`: cuenta con que alguien ya comprobó la sesión y dejó aquí el resultado. */
const KNOWS_USER = /\breq(uest)?\.(user|auth|session)\b|\.get\(\s*['"`](user|session|auth|jwtPayload)|\.var\.(user|session|auth)/;

/** Pregunta quién llama y puede negarse, o es quien deja apuntado quién es. */
const CHECKS_USER = /\b40[13]\b|\.set\(\s*['"`](user|session|auth|jwtPayload)|\breq(uest)?\.(user|auth|session)\s*=[^=]/;

/** Pistas sobre cómo atiende la ruta: si puede dejar pasar a la siguiente y si mira quién llama. */
function habitsOf({ handlers, written }: RouteShape): Pick<RouteEvidence, 'isSelective' | 'checksCaller' | 'readsUser'> {
  const functions = handlers.flatMap((handler) => functionsFrom(handler)).map((fn) => fn.getText());
  const isSelective = /:\w+[{(]/.test(written) || functions.some((text) => /\bnext\(\s*\)/.test(text));
  const checksCaller = functions.some((text) => GUARD_NAME.test(text) || CHECKS_USER.test(text));
  const readsUser = !checksCaller && functions.some((text) => KNOWS_USER.test(text));
  return { ...(isSelective && { isSelective }), ...(checksCaller && { checksCaller }), ...(readsUser && { readsUser }) };
}

/** Cabeceras que debe llevar toda respuesta. La sesión no cuenta: registrar antes lo público es una forma válida de dejarlo abierto. */
const COVERS_ALL = /^(cors|secureHeaders|helmet|csrf)$/;

function missedBy({ call, router }: Registration, path: string, all: Registration[]): string[] {
  const later = all.filter((other) => isMiddleware(other) && isSame(other.router, router) && other.call.getStart() > call.getEnd()).map(layerOf);
  return [...new Set(later.filter((layer) => matchesPath(layer.path, path)).flatMap(({ names }) => names).filter((name) => COVERS_ALL.test(name)))];
}

function routeFrom(entry: Registration, all: Registration[], root: string): RouteEvidence[] {
  const shape = shapeOf(entry);
  if (!shape) return [];
  const { router, call } = entry;
  const path = joinPath(router.base, shape.path);
  const layers = layersBefore(entry, all);
  const nodes = [...layers.filter((layer) => matchesPath(layer.path, path)).flatMap((layer) => layer.nodes), ...shape.handlers];
  const callee = call.getExpression();
  const missed = missedBy(entry, path, all);
  return [{
    router: routerId(router, root),
    method: shape.method,
    path,
    line: (Node.isPropertyAccessExpression(callee) ? callee.getNameNode() : call).getStartLineNumber(),
    middleware: [...layers.map(({ path: covers, names }) => ({ path: covers, names })), { path, names: shape.handlers.flatMap(middlewareNames) }],
    unvalidated: unvalidatedIn(shape.handlers, router.framework, [...shape.covered, ...nodes.flatMap(validatedBy)]),
    ...habitsOf(shape),
    ...(missed.length > 0 && { missed }),
  }];
}

/** `app.route('/notes', createNotes(deps))` publica las rutas que registra la fábrica. */
const withOrigin = (router: Router): Router[] => router.origin ? [router, ...withOrigin(router.origin)] : [router];

function mountsFrom(entry: Registration, all: Registration[], root: string): MountEvidence[] {
  const { router, args } = entry;
  const path = joinPath(router.base, literalOf(args[0]) ?? '/');
  const inline = { path: `${path}/*`, names: args.slice(0, -1).flatMap(middlewareNames) };
  const middleware = [...layersBefore(entry, all).map(({ path: covers, names }) => ({ path: covers, names })), inline];
  const targets = new Set(mountedBy(entry).flatMap(withOrigin).map((target) => routerId(target, root)));
  const own = routerId(router, root);
  return [...targets].filter((target) => target !== own).map((target) => ({ router: own, target, path, middleware }));
}

/** Rutas de NestJS, Hono, Express y las que Next.js o Expo Router deducen del nombre del archivo. */
export function routeEvidence(sf: SourceFile, root: string): NestLinks {
  const decorated = nestLinks(sf, root);
  if (decorated.nest || decorated.routes.length > 0) return decorated;
  const named = fileRoutes(sf, root);
  if (named.length > 0 || !MENTIONS_ROUTER.test(sf.getFullText())) return { routes: named, mounts: [] };
  const all = registrationsIn(sf, nodesOf(sf, SyntaxKind.CallExpression));
  return {
    routes: all.filter(({ method }) => method !== 'use' && method !== 'route').flatMap((entry) => routeFrom(entry, all, root)),
    mounts: all.flatMap((entry) => mountsFrom(entry, all, root)),
  };
}
