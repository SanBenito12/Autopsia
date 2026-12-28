import { BindingName, CallExpression, Node, SyntaxKind } from 'ts-morph';
import { InputSource } from '../../domain/types';
import { FunctionNode } from '../checks/ast';
import { VALIDATOR_NAME } from './middleware';
import { definitionOf, Framework, functionFrom } from './router';

const MAX_DEPTH = 3;
const READS: Record<string, InputSource> = {
  json: 'body', parseBody: 'body', formData: 'body', text: 'body', body: 'body', blob: 'body', arrayBuffer: 'body',
  query: 'query', queries: 'query', param: 'params', params: 'params',
};
const PARSERS = /^(parse|safeParse|parseAsync|safeParseAsync|check|Check|Decode|constructEvent(Async)?|verify\w*|assert\w*)$/;
/** Leen un formato, pero no comprueban lo que trae. */
const FORMATS = /^(JSON|Date|qs|url|querystring|path)\./;

/** Anotar un dato en el registro no es usarlo. */
const LOGGER = /^(console|(\w+\.)*(log|logger|pino))\.\w+$/i;

export interface Inputs {
  raw: Set<InputSource>;
  checked: Set<InputSource>;
}

/** Función que atiende la petición y cómo llama a esta: `c.req` en Hono, `req` en Express. */
interface Handler {
  fn: FunctionNode;
  framework: Framework;
  param: number;
}

const calleeName = (call: CallExpression): string => {
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) ? callee.getName() : callee.getText();
};

function isValidator(call: CallExpression): boolean {
  const text = call.getExpression().getText();
  return !FORMATS.test(text) && (PARSERS.test(calleeName(call)) || VALIDATOR_NAME.test(calleeName(call)));
}

const boundNames = (name: BindingName): string[] =>
  Node.isIdentifier(name) ? [name.getText()] : name.getDescendantsOfKind(SyntaxKind.BindingElement).flatMap((element) => boundNames(element.getNameNode()));

const mentions = (node: Node, names: string[]): boolean =>
  [node, ...node.getDescendantsOfKind(SyntaxKind.Identifier)].some((part) => Node.isIdentifier(part) && names.includes(part.getText()));

/** ¿La llamada valida ese argumento, ella misma o dentro de la función del proyecto a la que llega? */
function checksArgument(call: CallExpression, position: number, depth: number): boolean {
  if (isValidator(call)) return true;
  const fn = depth < MAX_DEPTH ? functionFrom(definitionOf(call.getExpression())) : undefined;
  const parameter = fn?.getParameters()[position];
  return !!fn && !!parameter && isChecked(boundNames(parameter.getNameNode()), fn, depth + 1);
}

function isChecked(names: string[], scope: Node, depth = 0): boolean {
  return scope.getDescendantsOfKind(SyntaxKind.CallExpression).some((call) => {
    const position = call.getArguments().findIndex((argument) => mentions(argument, names));
    return position >= 0 && checksArgument(call, position, depth);
  });
}

/** Sube por `await`, paréntesis, `?? {}` y accesos hasta donde se usa el valor leído. */
function outermost(node: Node): Node {
  const parent = node.getParent();
  const isPart = Node.isAwaitExpression(parent) || Node.isParenthesizedExpression(parent) || Node.isAsExpression(parent) ||
    Node.isNonNullExpression(parent) || Node.isPropertyAccessExpression(parent) || Node.isElementAccessExpression(parent) ||
    Node.isBinaryExpression(parent) || (Node.isCallExpression(parent) && parent.getExpression() === node);
  return parent && isPart ? outermost(parent) : node;
}

function isLogged(read: Node): boolean {
  const parent = outermost(read).getParent();
  return Node.isCallExpression(parent) && LOGGER.test(parent.getExpression().getText());
}

/** Comprobar el token del captcha no dice nada del resto de los datos. */
const PROOF_NAME = /token|captcha|csrf/i;

/** `const { token, ...input } = body`: tiene que pasar por un esquema lo que de verdad se usa. */
function isPatternChecked(name: BindingName, fn: Node): boolean {
  const rest = Node.isObjectBindingPattern(name) ? name.getElements().find((element) => element.getDotDotDotToken()) : undefined;
  if (rest) return isChecked([rest.getName()], fn);
  const names = boundNames(name);
  const values = names.filter((item) => !PROOF_NAME.test(item));
  return isChecked(values.length > 0 ? values : names, fn);
}

function isReadChecked(read: Node, fn: FunctionNode): boolean {
  const value = outermost(read);
  const parent = value.getParent();
  if (Node.isCallExpression(parent)) return checksArgument(parent, parent.getArguments().findIndex((argument) => argument === value), 0);
  return Node.isVariableDeclaration(parent) && isPatternChecked(parent.getNameNode(), fn);
}

/** Nombres que tiene la petición dentro de la función. */
function requestNames({ fn, framework, param }: Handler): string[] {
  const name = fn.getParameters()[param]?.getNameNode();
  if (!name) return [];
  if (!Node.isIdentifier(name)) return framework === 'hono' && boundNames(name).includes('req') ? ['req', 'req.raw'] : [];
  const text = name.getText();
  if (framework === 'express') return [text];
  const isUnpacked = fn.getDescendantsOfKind(SyntaxKind.VariableDeclaration)
    .some((variable) => variable.getInitializer()?.getText() === text && boundNames(variable.getNameNode()).includes('req'));
  return [`${text}.req`, `${text}.req.raw`, ...(isUnpacked ? ['req', 'req.raw'] : [])];
}

/** `const { body } = req` y `({ body }, res) => …` leen la petición sin nombrarla después. */
function unpackedReads({ fn, framework, param }: Handler, request: string[]): [InputSource, string[]][] {
  if (framework === 'hono') return [];
  const patterns = [
    fn.getParameters()[param]?.getNameNode(),
    ...fn.getDescendantsOfKind(SyntaxKind.VariableDeclaration)
      .filter((variable) => request.includes(variable.getInitializer()?.getText() ?? '')).map((variable) => variable.getNameNode()),
  ];
  return patterns.filter(Node.isObjectBindingPattern).flatMap((pattern) => pattern.getElements()).flatMap((element) => {
    const source = READS[element.getPropertyNameNode()?.getText() ?? element.getName()];
    return source ? [[source, boundNames(element.getNameNode())] as [InputSource, string[]]] : [];
  });
}

/** Otras funciones del proyecto que reciben la petición entera: `(c) => controller.create(c)`. */
function delegates({ fn, framework, param }: Handler): Handler[] {
  const name = fn.getParameters()[param]?.getName();
  return fn.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((call) => {
    const position = call.getArguments().findIndex((argument) => argument.getText() === name);
    const target = position >= 0 ? functionFrom(definitionOf(call.getExpression())) : undefined;
    return target ? [{ fn: target, framework, param: position }] : [];
  });
}

/** Datos de la petición que lee una función, separados según pasen o no por un esquema. */
export function inputsOf(handler: Handler, depth = 0): Inputs {
  const inputs: Inputs = { raw: new Set(), checked: new Set() };
  const add = (source: InputSource, isSafe: boolean) => (isSafe ? inputs.checked : inputs.raw).add(source);
  const request = requestNames(handler);
  for (const access of handler.fn.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)) {
    const source = READS[access.getName()];
    if (source && request.includes(access.getExpression().getText()) && !isLogged(access)) add(source, isReadChecked(access, handler.fn));
  }
  for (const [source, names] of unpackedReads(handler, request)) add(source, isChecked(names, handler.fn));
  if (depth >= MAX_DEPTH) return inputs;
  for (const inner of delegates(handler).map((next) => inputsOf(next, depth + 1))) {
    inner.raw.forEach((source) => add(source, false));
    inner.checked.forEach((source) => add(source, true));
  }
  return inputs;
}
