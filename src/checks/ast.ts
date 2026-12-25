import {
  ArrowFunction, ConstructorDeclaration, FunctionDeclaration, FunctionExpression, GetAccessorDeclaration,
  MethodDeclaration, Node, SetAccessorDeclaration, SourceFile, SyntaxKind,
} from 'ts-morph';
import { CodeFact } from '../types';

export type Fact = Omit<CodeFact, 'suppressedRules'>;
export type FunctionNode =
  | ArrowFunction | ConstructorDeclaration | FunctionDeclaration | FunctionExpression
  | GetAccessorDeclaration | MethodDeclaration | SetAccessorDeclaration;

export const JSX_KINDS = [SyntaxKind.JsxElement, SyntaxKind.JsxSelfClosingElement, SyntaxKind.JsxFragment];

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

export function functionsOf(sf: SourceFile): FunctionNode[] {
  return sf.getDescendants().filter((node): node is FunctionNode => isFunctionNode(node) && node.getBody() !== undefined);
}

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

const returnsJsx = (fn: FunctionNode): boolean => JSX_KINDS.some((kind) => fn.getDescendantsOfKind(kind).length > 0);
export const isComponent = (fn: FunctionNode): boolean => /^[A-Z]/.test(functionName(fn) ?? '') && returnsJsx(fn);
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
