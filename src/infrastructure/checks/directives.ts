import { Node, SourceFile } from 'ts-morph';
import { FunctionNode } from './ast';

const isDirective = (statement: Node | undefined, directive: string): boolean => {
  const expression = Node.isExpressionStatement(statement) ? statement.getExpression() : undefined;
  return Node.isStringLiteral(expression) && expression.getLiteralValue() === directive;
};

/** `'use client'` o `'use server'` al principio del archivo. */
export function hasDirective(sf: SourceFile, directive: 'use client' | 'use server'): boolean {
  if (!sf.getFullText().includes(directive)) return false;
  const statements = sf.getStatements();
  const end = statements.findIndex((statement) => !Node.isExpressionStatement(statement));
  return statements.slice(0, end === -1 ? undefined : end).some((statement) => isDirective(statement, directive));
}

/** `'use server'` dentro de una función. */
export function isServerFunction(fn: FunctionNode): boolean {
  const body = fn.getBody();
  return Node.isBlock(body) && isDirective(body.getStatements()[0], 'use server');
}
