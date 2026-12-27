import { Node, SyntaxKind } from 'ts-morph';
import { InputSource } from '../../domain/types';
import { isFunctionNode } from '../checks/ast';
import { literalOf } from './router';

/** `zValidator('json', …)`: primer argumento de los validadores de Hono. */
const TARGETS: Record<string, InputSource | null> = {
  json: 'body', form: 'body', query: 'query', param: 'params', header: null, cookie: null,
};
const ALL_INPUTS: InputSource[] = ['body', 'query', 'params'];
export const VALIDATOR_NAME = /valid|celebrate|schema/i;

/** Nombres por los que se reconoce un middleware: `requireAuth`, `jwt({…})`, `every(a, b)` o lo que llame uno en línea. */
export function middlewareNames(node: Node): string[] {
  if (Node.isIdentifier(node)) return [node.getText()];
  if (Node.isPropertyAccessExpression(node)) return [node.getName(), node.getText()];
  if (Node.isCallExpression(node)) return [node.getExpression(), ...node.getArguments()].flatMap(middlewareNames);
  if (Node.isSpreadElement(node)) return middlewareNames(node.getExpression());
  if (Node.isArrayLiteralExpression(node)) return node.getElements().flatMap(middlewareNames);
  if (!isFunctionNode(node)) return [];
  return node.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((call) => middlewareNames(call.getExpression()));
}

/** Entradas que un middleware deja validadas. */
export function validatedBy(node: Node): InputSource[] {
  if (Node.isArrayLiteralExpression(node)) return node.getElements().flatMap(validatedBy);
  const callee = Node.isCallExpression(node) ? node.getExpression() : node;
  if (isFunctionNode(callee) || !VALIDATOR_NAME.test(callee.getText())) return [];
  const target = Node.isCallExpression(node) ? literalOf(node.getArguments()[0]) : undefined;
  if (target === undefined || !(target in TARGETS)) return ALL_INPUTS;
  return [TARGETS[target] ?? []].flat();
}
