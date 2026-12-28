import * as path from 'path';
import { CallExpression, Node, SyntaxKind } from 'ts-morph';
import { joinPath } from '../../domain/rules/route-path';
import { RouterId } from '../../domain/types';
import { definitionsOf, enclosingFunction, functionName, FunctionNode, isFunctionNode } from '../checks/ast';

export type Framework = 'hono' | 'express';

/** Router al que pertenece una llamada como `app.get(…)`. */
export interface Router {
  framework: Framework;
  /** Archivo y nombre de la variable donde se guarda. */
  owner: Node;
  name: string;
  /** Prefijo acumulado con basePath() */
  base: string;
  /** Función que lo crea ya configurado: `createApp()`. Su middleware también cuenta. */
  factory?: FunctionNode;
  /** El router tal como lo crea su fábrica: ahí se registran las rutas que ya trae. */
  origin?: Router;
}

const MAX_DEPTH = 6;
const EXPRESS_ORIGIN = /^(express|Router|express\.Router)$/;
const HONO_FACTORY = /\.createApp$/;
const ROUTER_TYPES: [Framework, RegExp][] = [
  ['hono', /\b\w*(Hono|OpenAPI)\w*\b/],
  ['express', /\b(Router|IRouter|Express|Application)\b/],
];

export function unwrap(node: Node | undefined): Node | undefined {
  const isWrapper = Node.isParenthesizedExpression(node) || Node.isAsExpression(node) || Node.isSatisfiesExpression(node) ||
    Node.isNonNullExpression(node) || Node.isAwaitExpression(node);
  return isWrapper ? unwrap(node.getExpression()) : node;
}

/** Definición de `users`, `handlers.list` o de lo que se importa con ese nombre. */
export function definitionOf(node: Node | undefined): Node | undefined {
  const target = Node.isPropertyAccessExpression(node) ? node.getNameNode() : node;
  return target && definitionsOf(target).find((definition) => !definition.getSourceFile().isDeclarationFile());
}

/** Dónde queda guardado un router: su variable, la función que lo devuelve o el export por defecto. */
function ownerOf(node: Node): { owner: Node; name: string } {
  const owner = node.getFirstAncestor((a) => Node.isVariableDeclaration(a) || Node.isExportAssignment(a) || isFunctionNode(a)) ?? node;
  if (Node.isVariableDeclaration(owner)) return { owner, name: owner.getName() };
  return { owner, name: isFunctionNode(owner) ? functionName(owner) ?? 'default' : 'default' };
}

/** Lo que devuelve una función: el cuerpo conciso o sus return propios. */
export function returnedBy(fn: FunctionNode): Node[] {
  const body = fn.getBody();
  if (body && !Node.isBlock(body)) return [body];
  return fn.getDescendantsOfKind(SyntaxKind.ReturnStatement)
    .filter((statement) => enclosingFunction(statement) === fn).flatMap((statement) => statement.getExpression() ?? []);
}

export function functionFrom(definition: Node | undefined): FunctionNode | undefined {
  const holdsValue = Node.isVariableDeclaration(definition) || Node.isPropertyAssignment(definition) || Node.isPropertyDeclaration(definition);
  const value = holdsValue ? unwrap(definition.getInitializer()) : definition;
  return value && isFunctionNode(value) ? value : undefined;
}

function fromFactory(call: CallExpression, depth: number): Router | undefined {
  const factory = functionFrom(definitionOf(call.getExpression()));
  if (!factory) return undefined;
  const made = returnedBy(factory).map((value) => resolveRouter(value, depth + 1)).find(Boolean);
  return made && { ...made, ...ownerOf(call), factory, origin: made };
}

function fromCall(call: CallExpression, depth: number): Router | undefined {
  const callee = call.getExpression();
  const text = callee.getText();
  if (EXPRESS_ORIGIN.test(text)) return { framework: 'express', base: '/', ...ownerOf(call) };
  if (!Node.isPropertyAccessExpression(callee)) return fromFactory(call, depth);
  // Bajar por una cadena de rutas no cuenta: puede ser tan larga como la API.
  const previous = resolveRouter(callee.getExpression(), depth);
  if (previous && callee.getName() === 'basePath') return { ...previous, base: joinPath(previous.base, literalOf(call.getArguments()[0]) ?? '') };
  if (previous) return previous;
  return HONO_FACTORY.test(text) ? { framework: 'hono', base: '/', ...ownerOf(call) } : fromFactory(call, depth);
}

function fromDefinition(definition: Node | undefined, depth: number): Router | undefined {
  if (Node.isVariableDeclaration(definition)) return resolveRouter(definition.getInitializer(), depth + 1);
  if (Node.isExportAssignment(definition)) return resolveRouter(definition.getExpression(), depth + 1);
  if (!Node.isParameterDeclaration(definition)) return undefined;
  const type = definition.getTypeNode()?.getText() ?? '';
  const framework = ROUTER_TYPES.find(([, pattern]) => pattern.test(type))?.[0];
  return framework && { framework, owner: definition, name: ownerOf(definition).name, base: '/' };
}

/** Sigue cadenas, alias, imports y fábricas hasta el `new Hono()` o `express()` de origen. */
export function resolveRouter(expression: Node | undefined, depth = 0): Router | undefined {
  const node = unwrap(expression);
  if (!node || depth > MAX_DEPTH) return undefined;
  if (Node.isNewExpression(node)) {
    return /Hono$/.test(node.getExpression().getText()) ? { framework: 'hono', base: '/', ...ownerOf(node) } : undefined;
  }
  if (Node.isCallExpression(node)) return fromCall(node, depth);
  return Node.isIdentifier(node) || Node.isPropertyAccessExpression(node) ? fromDefinition(definitionOf(node), depth) : undefined;
}

export const routerId = ({ owner, name }: Router, root: string): RouterId =>
  `${path.relative(root, owner.getSourceFile().getFilePath()).split(path.sep).join('/')}#${name}`;

/** Valor de un texto literal o de una constante cuyo tipo es ese texto. */
export function literalOf(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) return node.getLiteralValue();
  const type = node.getType();
  return type.isStringLiteral() ? String(type.getLiteralValue()) : undefined;
}
