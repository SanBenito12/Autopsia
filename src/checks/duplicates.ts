import { Node, SourceFile } from 'ts-morph';
import { Fact, functionName, functionsOf } from './ast';

/** Por debajo de esto, repetir es más barato que abstraer. */
const MIN_STATEMENTS = 4;
const MIN_LENGTH = 200;

/** Texto del cuerpo sin comentarios ni espacios, a partir de los tokens del AST. */
function fingerprint(body: Node): string {
  const tokens: string[] = [];
  const visit = (node: Node): void => {
    const children = node.getChildren();
    if (children.length === 0) tokens.push(node.getText());
    else children.forEach(visit);
  };
  visit(body);
  return tokens.filter(Boolean).join(' ');
}

/**
 * Funciones copiadas y pegadas en todo el proyecto. Compara el cuerpo exacto
 * (ignorando formato y comentarios) y reporta cada copia, no la original.
 */
export function duplicateFunctionFacts(files: { path: string; source: SourceFile }[]): Map<string, Fact[]> {
  const originals = new Map<string, string>();
  const facts = new Map<string, Fact[]>();
  for (const { path, source } of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    for (const fn of functionsOf(source)) {
      const body = fn.getBody();
      if (!body || !Node.isBlock(body) || body.getStatements().length < MIN_STATEMENTS || body.getText().length < MIN_LENGTH) continue;
      const key = fingerprint(body);
      const original = originals.get(key);
      const name = functionName(fn) ?? '(callback)';
      if (original === undefined) {
        originals.set(key, `${name} (${path.replace(/\\/g, '/')})`);
        continue;
      }
      const fact: Fact = { kind: 'duplicate-function', line: fn.getStartLineNumber(), params: { p0: name, p1: original } };
      facts.set(path, [...(facts.get(path) ?? []), fact]);
    }
  }
  return facts;
}
