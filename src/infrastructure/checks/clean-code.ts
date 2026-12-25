import { Node, SourceFile, SyntaxKind } from 'ts-morph';
import { QualityLimits } from '../../domain/types';
import { Fact, forEachOwn, functionName, FunctionNode, functionsOf, isReactScope, nodesOf } from './ast';
import { cognitiveComplexity, firstTooDeep } from './complexity';

const CALLBACK = '(callback)';

/** Líneas con código: sin contar las vacías ni las que solo tienen comentarios. */
function codeLines(node: Node): number {
  let insideBlockComment = false;
  return node.getText().split('\n').filter((raw) => {
    const line = raw.trim();
    if (insideBlockComment) {
      insideBlockComment = !line.includes('*/');
      return false;
    }
    if (line.startsWith('/*')) {
      insideBlockComment = !line.includes('*/');
      return false;
    }
    return line !== '' && !line.startsWith('//');
  }).length;
}

/** Una función que solo devuelve datos, estilos o marcado es larga, pero no hace muchas cosas. */
const MIN_STATEMENTS_TO_SPLIT = 5;

function countStatements(fn: FunctionNode): number {
  let count = 0;
  forEachOwn(fn, (node) => {
    if (Node.isStatement(node) && !Node.isBlock(node)) count += 1;
  });
  return count;
}

/** `T extends any[]` restringe un genérico y el any de un JSDoc es documentación: no apagan ninguna comprobación. */
const isHarmlessAny = (node: Node): boolean =>
  !!node.getFirstAncestor((a) => Node.isTypeParameterDeclaration(a) || Node.isConditionalTypeNode(a) || Node.isJSDoc(a));

function functionFacts(fn: FunctionNode, limits: Required<QualityLimits>): Fact[] {
  const facts: Fact[] = [];
  const name = functionName(fn);
  const line = fn.getStartLineNumber();

  // Componentes y hooks tienen su propio límite en component-size.
  if (name && !isReactScope(fn)) {
    const lines = codeLines(fn);
    if (lines > limits.functionLines && countStatements(fn) >= MIN_STATEMENTS_TO_SPLIT) {
      facts.push({ kind: 'function-size', line, params: { p0: name, p1: lines, p2: limits.functionLines } });
    }
  }

  const complexity = cognitiveComplexity(fn);
  if (complexity > limits.cognitiveComplexity) {
    facts.push({ kind: 'cognitive-complexity', line, params: { p0: name ?? CALLBACK, p1: complexity, p2: limits.cognitiveComplexity } });
  }

  const deep = firstTooDeep(fn, limits.nestingDepth);
  if (deep) {
    facts.push({ kind: 'deep-nesting', line: deep.node.getStartLineNumber(), params: { p0: name ?? CALLBACK, p1: limits.nestingDepth } });
  }

  // En constructores los parámetros suelen ser dependencias inyectadas.
  const parameters = fn.getParameters().length;
  if (parameters > limits.parameters && name && !Node.isConstructorDeclaration(fn)) {
    facts.push({ kind: 'too-many-params', line, params: { p0: name, p1: parameters, p2: limits.parameters } });
  }
  return facts;
}

/** `any` y supresiones de TypeScript: apagan la red de seguridad que evita bugs. */
function typeSafetyFacts(sf: SourceFile): Fact[] {
  const facts: Fact[] = nodesOf(sf, SyntaxKind.AnyKeyword)
    .filter((node) => !isHarmlessAny(node))
    .map((node) => ({ kind: 'explicit-any' as const, line: node.getStartLineNumber(), params: {} }));
  sf.getFullText().split(/\r?\n/).forEach((text, index) => {
    const directive = text.match(/^\s*(?:\/\/|\/\*|\{\/\*)\s*@ts-(ignore|nocheck)\b/);
    if (directive) facts.push({ kind: 'ts-suppression', line: index + 1, params: { p0: `@ts-${directive[1]}` } });
  });
  return facts;
}

export function cleanCodeFacts(sf: SourceFile, limits: Required<QualityLimits>): Fact[] {
  const facts = [...functionsOf(sf).flatMap((fn) => functionFacts(fn, limits)), ...typeSafetyFacts(sf)];
  const lines = codeLines(sf);
  if (lines > limits.fileLines) facts.push({ kind: 'file-size', line: 1, params: { p0: lines, p1: limits.fileLines } });
  return facts;
}
