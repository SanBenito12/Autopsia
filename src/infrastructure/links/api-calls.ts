import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { ApiCall } from '../../domain/types';
import { FunctionNode, isLocalName, nodesOf } from '../checks/ast';
import { functionsBehind } from '../checks/callees';
import { definitionOf, unwrap } from '../routes/router';
import { UNKNOWN_ORIGIN } from '../../domain/rules/api-calls';
import { bind, boundTo, GAP, PENDING, Scope, textOf } from './written-text';

const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head']);
const CLIENT_FACTORY = /\b(axios\.create|ky\.(create|extend)|ofetch\.create|wretch)\(/;
const CLIENT_NAME = /^(axios|ky|ofetch|\$fetch)$/;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.[\d.]+)(:\d+)?/i;
/** Un dominio escrito, o uno que solo se conoce al ejecutar: `${API_URL}/users`. */
const ORIGIN = /^(https?:\/\/[^/\u0000\u0001]+|\u0000)/i;
/** Cómo se suele llamar a lo que envuelve a fetch. Evita seguir cualquier función del proyecto. */
const WRAPPER_NAME = /fetch|request|http|api|call|send|get|post|put|patch|delete|query|load|submit/i;
const MAX_WRAPPERS = 4;

const UNKNOWN = /[\u0000\u0001]/;

/** Ruta que pide la llamada, o undefined si no se puede saber. */
function pathFrom(address: string): string | undefined {
  const [written] = address.replace(/^[\u0000\u0001]+/, '').split(/[?#]/);
  if (!written.startsWith('/') || written.startsWith('//')) return undefined;
  const parts = written.split('/').filter(Boolean).map((part) => {
    if (part === GAP || part === PENDING) return ':param';
    // `/users${query}`: lo pegado a un nombre suele ser la query, no parte de la ruta.
    return UNKNOWN.test(part) ? part.slice(0, part.search(UNKNOWN)) || ':param' : part;
  });
  return parts.length > 0 && parts.some((part) => part !== ':param') ? `/${parts.join('/')}` : undefined;
}

/** ¿Es axios, ky o una instancia creada con ellos en el proyecto? */
function isClient(node: Node): boolean {
  if (CLIENT_NAME.test(node.getText())) return true;
  const definition = definitionOf(node);
  return Node.isVariableDeclaration(definition) && CLIENT_FACTORY.test(definition.getInitializer()?.getText() ?? '');
}

interface Request {
  method: string;
  /** Texto de la URL, con marcas donde no se sabe. */
  url: string;
}

function methodOf(options: Node | undefined, scope: Scope): string {
  const bound = boundTo(options, scope);
  if (bound) return methodOf(bound.node, bound.scope);
  const value = unwrap(options);
  if (!value) return 'GET';
  if (!Node.isObjectLiteralExpression(value)) return '*';
  const method = value.getProperty('method');
  const written = Node.isPropertyAssignment(method) ? method.getInitializer() : Node.isShorthandPropertyAssignment(method) ? method.getNameNode() : undefined;
  if (written) {
    const text = textOf(written, scope);
    return text && !UNKNOWN.test(text) ? text.toUpperCase() : '*';
  }
  const spreads = value.getProperties().filter(Node.isSpreadAssignment);
  return spreads.length === 1 ? methodOf(spreads[0].getExpression(), scope) : spreads.length > 1 ? '*' : 'GET';
}

/** La petición que hace la propia llamada, sin seguir otras funciones. */
function directRequest(call: CallExpression, scope: Scope): Request | undefined {
  const callee = call.getExpression();
  const [target, options] = call.getArguments();
  const isFetch = /^(globalThis\.|window\.)?fetch$/.test(callee.getText()) && !(Node.isIdentifier(callee) && isLocalName(callee));
  const verb = Node.isPropertyAccessExpression(callee) && VERBS.has(callee.getName()) && isClient(callee.getExpression()) ? callee.getName().toUpperCase() : undefined;
  if (!target || (!isFetch && !verb)) return undefined;
  const url = textOf(target, scope);
  return url === undefined ? undefined : { method: verb ?? methodOf(options, scope), url };
}

const wrapperCache = new WeakMap<object, boolean>();
const MENTIONS_REQUEST = /\b(axios|ky|ofetch)\b|\w*(fetch|request|http|api|call|send|get|post|put|patch|delete|query|load|submit)\w*\s*[(<]/i;

/** Descarta en seguida las funciones que no pueden terminar en una petición. */
function mayRequest(fn: FunctionNode): boolean {
  const known = wrapperCache.get(fn.compilerNode);
  if (known !== undefined) return known;
  const answer = MENTIONS_REQUEST.test(fn.getText()) && fn.getParameters().length > 0;
  wrapperCache.set(fn.compilerNode, answer);
  return answer;
}

const calledName = (call: CallExpression): string => {
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) ? callee.getName() : callee.getText();
};

/** `/v1${path}` dentro de la función que envuelve a fetch: la ruta completa la sabe quien la llama. */
const isTemplate = ({ url }: Request): boolean => url === PENDING || new RegExp(`[^/]${PENDING}|${PENDING}$`).test(url.split('?')[0].replace(/\/\u0001$/, ''));
/** Ya se cuenta donde está escrita: `getOrders()` no es una petición más. */
const isComplete = (request: Request | undefined): boolean => !!request && !isTemplate(request) && request.method !== '*';

/** Petición que termina haciendo `request('/orders', 'POST')`, aunque por dentro pase por otras funciones. */
function requestOf(call: CallExpression, scope: Scope = new Map(), depth = 0): Request | undefined {
  const direct = directRequest(call, scope);
  if (direct || depth >= MAX_WRAPPERS || call.getArguments().length === 0 || !WRAPPER_NAME.test(calledName(call))) return direct;
  const [wrapper] = functionsBehind(call.getExpression()) ?? [];
  if (!wrapper || !mayRequest(wrapper)) return undefined;
  const inner = bind(wrapper, call, scope);
  for (const nested of wrapper.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const request = requestOf(nested, inner, depth + 1);
    if (request) return isComplete(requestOf(nested, new Map(), depth + 1)) ? undefined : request;
  }
  return undefined;
}

/** Peticiones a una API que hace un archivo, también las que pasan por funciones del proyecto. */
export function apiCalls(sf: SourceFile): ApiCall[] {
  if (!/fetch|axios|\bky\b|request|\.(get|post|put|patch|delete)\b|api/i.test(sf.getFullText())) return [];
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const request = requestOf(call);
    if (!request || isTemplate(request)) return [];
    const address = request.url.replace(LOCAL_ORIGIN, '');
    const [origin] = ORIGIN.exec(address) ?? [];
    const path = pathFrom(origin ? address.slice(origin.length) : address);
    return path ? [{ method: request.method, path, line: call.getStartLineNumber(), ...(origin && { origin: origin === GAP ? UNKNOWN_ORIGIN : origin }) }] : [];
  });
}
