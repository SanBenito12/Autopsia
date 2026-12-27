import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { ApiCall } from '../../domain/types';
import { isLocalName, nodesOf } from '../checks/ast';
import { definitionOf, literalOf, unwrap } from '../routes/router';

const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head']);
const CLIENT_FACTORY = /\b(axios\.create|ky\.(create|extend)|ofetch\.create|wretch)\(/;
const CLIENT_NAME = /^(axios|ky|ofetch|\$fetch)$/;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.[\d.]+)(:\d+)?/i;
/** Marca de un valor que solo se conoce al ejecutar. */
const GAP = '\u0000';

/** Texto de la URL con un hueco por cada valor interpolado; undefined si no hay nada escrito. */
function writtenUrl(node: Node | undefined): string | undefined {
  const value = unwrap(node);
  if (Node.isTemplateExpression(value)) {
    return value.getTemplateSpans().reduce((text, span) => text + GAP + span.getLiteral().getLiteralText(), value.getHead().getLiteralText());
  }
  if (Node.isBinaryExpression(value) && value.getOperatorToken().getText() === '+') {
    return (writtenUrl(value.getLeft()) ?? GAP) + (writtenUrl(value.getRight()) ?? GAP);
  }
  return literalOf(value);
}

/** Ruta que pide la llamada, o undefined si va a otro dominio o no se puede saber. */
function pathFrom(written: string): string | undefined {
  const [address] = written.replace(LOCAL_ORIGIN, '').replace(/^\u0000+/, '').split(/[?#]/);
  if (!address.startsWith('/') || address.startsWith('//')) return undefined;
  const parts = address.split('/').filter(Boolean).map((part) => {
    if (part === GAP) return ':param';
    // `/users${query}`: lo pegado a un nombre suele ser la query, no parte de la ruta.
    return part.includes(GAP) ? part.slice(0, part.indexOf(GAP)) || ':param' : part;
  });
  return parts.length > 0 && parts.some((part) => part !== ':param') ? `/${parts.join('/')}` : undefined;
}

function methodOf(options: Node | undefined): string {
  if (!options) return 'GET';
  if (!Node.isObjectLiteralExpression(options)) return '*';
  const method = options.getProperty('method');
  if (Node.isPropertyAssignment(method)) return literalOf(method.getInitializer())?.toUpperCase() ?? '*';
  return method || options.getProperties().some(Node.isSpreadAssignment) ? '*' : 'GET';
}

/** ¿Es axios, ky o una instancia creada con ellos en el proyecto? */
function isClient(node: Node): boolean {
  if (CLIENT_NAME.test(node.getText())) return true;
  const definition = definitionOf(node);
  return Node.isVariableDeclaration(definition) && CLIENT_FACTORY.test(definition.getInitializer()?.getText() ?? '');
}

function requestOf(call: CallExpression): { method: string; url: Node | undefined } | undefined {
  const callee = call.getExpression();
  const [url, options] = call.getArguments();
  if (Node.isIdentifier(callee) && callee.getText() === 'fetch') return isLocalName(callee) ? undefined : { method: methodOf(options), url };
  if (!Node.isPropertyAccessExpression(callee) || !VERBS.has(callee.getName())) return undefined;
  // Antes de preguntar al compilador: `map.get(id)` no es una petición.
  return pathLike(url) && isClient(callee.getExpression()) ? { method: callee.getName().toUpperCase(), url } : undefined;
}

const pathLike = (url: Node | undefined): boolean => !!url && /^[`'"](\/|\$\{|https?:)/.test(url.getText());

/** Peticiones a una API propia que hace un archivo. */
export function apiCalls(sf: SourceFile): ApiCall[] {
  if (!/\bfetch\(|axios|\bky\b|ofetch|\.(get|post|put|patch|delete)\b/.test(sf.getFullText())) return [];
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const request = requestOf(call);
    const written = request && writtenUrl(request.url);
    const path = written === undefined ? undefined : pathFrom(written);
    return request && path ? [{ method: request.method, path, line: call.getStartLineNumber() }] : [];
  });
}
