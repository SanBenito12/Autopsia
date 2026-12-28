import * as path from 'path';
import {
  ArrowFunction, CallExpression, ClassDeclaration, ConstructorDeclaration, FunctionDeclaration, FunctionExpression, GetAccessorDeclaration, Identifier,
  JsxOpeningElement, JsxSelfClosingElement, KindToNodeMappings, MethodDeclaration, Node, SetAccessorDeclaration, SourceFile, Symbol as TsSymbol, SyntaxKind, Type,
} from 'ts-morph';
import { CodeFact, Confidence } from '../../domain/types';

export type Fact = Omit<CodeFact, 'suppressedRules'>;
export type FunctionNode =
  | ArrowFunction | ConstructorDeclaration | FunctionDeclaration | FunctionExpression
  | GetAccessorDeclaration | MethodDeclaration | SetAccessorDeclaration;

const JSX_KINDS = [SyntaxKind.JsxElement, SyntaxKind.JsxSelfClosingElement, SyntaxKind.JsxFragment];

export const shorten = (text: string) => {
  const flat = text.replace(/\s+/g, ' ');
  return flat.length > 40 ? `${flat.slice(0, 37)}…` : flat;
};
export const isJsx = (node: Node | undefined): boolean => !!node && JSX_KINDS.includes(node.getKind());
/** Archivos donde puede haber JSX: .tsx, .jsx y también .js (habitual en React Native). */
export const mayContainJsx = (sf: SourceFile): boolean => /\.(tsx|[cm]?jsx?)$/i.test(sf.getFilePath());

export function isFunctionNode(node: Node): node is FunctionNode {
  return Node.isArrowFunction(node) || Node.isFunctionExpression(node) || Node.isFunctionDeclaration(node) ||
    Node.isMethodDeclaration(node) || Node.isConstructorDeclaration(node) ||
    Node.isGetAccessorDeclaration(node) || Node.isSetAccessorDeclaration(node);
}

const nodeCache = new WeakMap<object, Map<SyntaxKind, Node[]>>();

/** Nodos de un tipo, en orden de aparición. Todas las comprobaciones comparten el mismo recorrido del archivo. */
export function nodesOf<K extends SyntaxKind>(sf: SourceFile, kind: K): KindToNodeMappings[K][] {
  const byKind = nodeCache.get(sf.compilerNode) ?? new Map<SyntaxKind, Node[]>();
  nodeCache.set(sf.compilerNode, byKind);
  const nodes = byKind.get(kind) ?? sf.getDescendantsOfKind(kind);
  byKind.set(kind, nodes);
  return nodes as KindToNodeMappings[K][];
}

/** Mezcla varios tipos en el orden del documento: el nodo que contiene va antes que el contenido. */
export const inDocumentOrder = <T extends Node>(nodes: T[]): T[] =>
  [...nodes].sort((a, b) => a.getPos() - b.getPos() || b.getEnd() - a.getEnd());

const functionCache = new WeakMap<object, FunctionNode[]>();

export function functionsOf(sf: SourceFile): FunctionNode[] {
  const cached = functionCache.get(sf.compilerNode);
  if (cached) return cached;
  const functions = inDocumentOrder<FunctionNode>([
    ...nodesOf(sf, SyntaxKind.ArrowFunction), ...nodesOf(sf, SyntaxKind.FunctionExpression),
    ...nodesOf(sf, SyntaxKind.FunctionDeclaration), ...nodesOf(sf, SyntaxKind.MethodDeclaration),
    ...nodesOf(sf, SyntaxKind.Constructor), ...nodesOf(sf, SyntaxKind.GetAccessor), ...nodesOf(sf, SyntaxKind.SetAccessor),
  ].filter((fn) => fn.getBody() !== undefined));
  functionCache.set(sf.compilerNode, functions);
  return functions;
}

export type Opening = JsxOpeningElement | JsxSelfClosingElement;
export const openingsOf = (sf: SourceFile): Opening[] =>
  [...nodesOf(sf, SyntaxKind.JsxOpeningElement), ...nodesOf(sf, SyntaxKind.JsxSelfClosingElement)];
export const tagOf = (element: Opening): string => element.getTagNameNode().getText();

/** Lo que se llama, aunque esté escrito en varias líneas: `db.update` en `db\n  .update(users)`. */
export const calleeOf = (call: CallExpression): string => call.getExpression().getText().replace(/\s*\n\s*/g, '');

/** Comprobación sobre una llamada; `callee` es el texto de lo que se invoca. */
export type CallCheck = (call: CallExpression, callee: string) => Fact[];

export function checkCalls(sf: SourceFile, checks: CallCheck[]): Fact[] {
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const callee = calleeOf(call);
    return checks.flatMap((check) => check(call, callee));
  });
}

export const factAt = (kind: Fact['kind'], node: Node, name: string, confidence?: Confidence): Fact =>
  ({ kind, line: node.getStartLineNumber(), params: { p0: name }, ...(confidence && { confidence }) });

/** Lo que nombra un identificador, siguiendo los imports hasta su origen. */
function symbolBehind(node: Identifier): TsSymbol | undefined {
  const parent = node.getParent();
  // En `{ total }` el identificador es a la vez la propiedad y la variable: interesa la variable.
  const symbol = Node.isShorthandPropertyAssignment(parent) ? parent.getValueSymbol() : node.getSymbol();
  return symbol?.getAliasedSymbol() ?? symbol;
}

/**
 * Dónde se define un identificador. Se pregunta al mismo programa que ya resolvió los
 * tipos: el servicio de lenguaje daría lo mismo, pero prepara otro desde cero.
 */
export const definitionsOf = (node: Node): Node[] => Node.isIdentifier(node) ? symbolBehind(node)?.getDeclarations() ?? [] : [];

export function enclosingFunction(node: Node): FunctionNode | undefined {
  return node.getFirstAncestor((ancestor) => isFunctionNode(ancestor)) as FunctionNode | undefined;
}

const WRAPPERS = /(^|\.)(memo|forwardRef|observer|useCallback|debounce|throttle)$/;

/** Nombre con el que se conoce la función: propio, de la variable o de la propiedad que la guarda. */
export function functionName(fn: FunctionNode): string | undefined {
  if (Node.isConstructorDeclaration(fn)) return 'constructor';
  if (!Node.isArrowFunction(fn) && fn.getName()) return fn.getName();
  let holder: Node | undefined = fn.getParent();
  while (Node.isCallExpression(holder) && WRAPPERS.test(holder.getExpression().getText())) holder = holder.getParent();
  if (Node.isVariableDeclaration(holder) || Node.isPropertyAssignment(holder) || Node.isPropertyDeclaration(holder)) {
    return holder.getName();
  }
  return undefined;
}

export const isHookName = (name: string | undefined): boolean => !!name && /^use[A-Z0-9]/.test(name) && !/^useCase/.test(name);

export const containsJsx = (node: Node): boolean => JSX_KINDS.some((kind) => node.getFirstDescendantByKind(kind) !== undefined);
const isComponent = (fn: FunctionNode): boolean => /^[A-Z]/.test(functionName(fn) ?? '') && containsJsx(fn);
export const isReactScope = (fn: FunctionNode): boolean => isHookName(functionName(fn)) || isComponent(fn);

/** Recorre el cuerpo de una función sin entrar en las funciones anidadas. */
export function forEachOwn(fn: FunctionNode, visit: (node: Node) => void): void {
  const step = (node: Node): void => {
    visit(node);
    if (!isFunctionNode(node) && !Node.isClassDeclaration(node)) node.forEachChild(step);
  };
  fn.getBody()?.forEachChild(step);
}

/** ¿El nodo está en el `try` (no en el catch ni el finally) de un bloque con catch? */
export function isGuardedByCatch(node: Node, boundary?: Node): boolean {
  for (let current: Node = node, parent = node.getParent(); parent && current !== boundary; current = parent, parent = parent.getParent()) {
    if (Node.isTryStatement(parent) && parent.getTryBlock() === current && parent.getCatchClause()) return true;
  }
  return false;
}

/** ¿El identificador apunta a algo declarado o importado en este mismo archivo? */
export function isLocalName(identifier: Node): boolean {
  const declarations = identifier.getSymbol()?.getDeclarations() ?? [];
  return declarations.some((declaration) => declaration.getSourceFile() === identifier.getSourceFile());
}

export function isPromise(node: Node): boolean {
  const type = node.getType();
  return !type.isAny() && (type.getSymbol()?.getName() === 'Promise' || type.getUnionTypes().some((t) => t.getSymbol()?.getName() === 'Promise'));
}

/** Clase del proyecto a la que corresponde un tipo. */
export const classBehind = (type: Type): ClassDeclaration | undefined =>
  type.getNonNullableType().getSymbol()?.getDeclarations().find(Node.isClassDeclaration);

/** Identifica una clase en todo el proyecto: `src/users/users.dto.ts#CreateUserDto`. */
export const classId = (node: ClassDeclaration, root: string): string =>
  `${path.relative(root, node.getSourceFile().getFilePath()).split(path.sep).join('/')}#${node.getName() ?? 'default'}`;

export const isEffect = (callee: string): boolean => /^(React\.)?useEffect$/.test(callee);

/** Función vacía y sin un comentario que explique por qué: `() => {}`. */
export const isEmptyFunction = (node: Node | undefined): boolean =>
  !!node && isFunctionNode(node) && /^\{\s*\}$/.test(node.getBody()?.getText() ?? '');

/** Función en línea que recibe un efecto o un iterador. */
export function inlineCallback(call: CallExpression): ArrowFunction | FunctionExpression | undefined {
  const callback = call.getArguments()[0];
  return Node.isArrowFunction(callback) || Node.isFunctionExpression(callback) ? callback : undefined;
}

/**
 * Cuerpo de un efecto que no devuelve limpieza. La forma concisa
 * `useEffect(() => service.subscribe(…), [])` ya devuelve el unsubscribe.
 */
export function bodyWithoutCleanup(call: CallExpression): Node | undefined {
  const effect = inlineCallback(call);
  const body = effect?.getBody();
  if (!Node.isBlock(body)) return undefined;
  const returnsCleanup = body.getDescendantsOfKind(SyntaxKind.ReturnStatement).some((statement) =>
    statement.getExpression() !== undefined && statement.getFirstAncestor((a) => Node.isFunctionLikeDeclaration(a)) === effect);
  return returnsCleanup ? undefined : body;
}
