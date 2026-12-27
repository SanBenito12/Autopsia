import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { enclosingFunction, Fact, factAt, isFunctionNode, isLocalName, nodesOf } from './ast';

/** Leer un archivo local con fetch acaba en blob(): solo interesa lo que se trata como datos. */
const READS_BODY = String.raw`\.json\(`;
/** Un esquema rechaza un cuerpo de error igual que lo haría comprobar el estado. */
/** `if (body.error)` también distingue un fallo. */
const VALIDATES = /\.error\b|\.(safeParse|parse|parseAsync|safeParseAsync|validate|assert)\(|\b(assert|validate)\w*\(/;

const escape = (name: string): string => name.replace(/\$/g, '\\$');

/** Lee el cuerpo de la respuesta sin mirar antes si la petición salió bien. */
function readsBlindly(name: string, scope: string): boolean {
  const own = `(?<![\\w$.])${escape(name)}`;
  if (!new RegExp(own + READS_BODY).test(scope) || VALIDATES.test(scope)) return false;
  // `res.ok`, `res.status`, `const { ok } = res` o pasársela entera a otra función que lo compruebe.
  return !new RegExp(`${own}[?!]?\\.(ok|status|headers)\\b|=\\s*${escape(name)}\\s*[;\\n]|\\(\\s*${escape(name)}\\s*[,)]|return ${escape(name)}\\s*[;}]`).test(scope);
}

/** `fetch(url).then((res) => res.json())` */
function chained(call: CallExpression): Fact[] {
  const access = call.getParent();
  const then = access?.getParent();
  if (!Node.isPropertyAccessExpression(access) || access.getName() !== 'then' || !Node.isCallExpression(then)) return [];
  const callback = then.getArguments()[0];
  if (!callback || !isFunctionNode(callback)) return [];
  const parameter = callback.getParameters()[0]?.getName();
  const chain = then.getFirstAncestorByKind(SyntaxKind.ExpressionStatement)?.getText() ?? callback.getText();
  return parameter && readsBlindly(parameter, callback.getText().replace(/^[^=]*=>/, '')) && !VALIDATES.test(chain) ? [factAt('unchecked-response', call, 'fetch')] : [];
}

/** `const res = await fetch(url); const data = await res.json();` */
function awaited(call: CallExpression): Fact[] {
  const variable = call.getParentIfKind(SyntaxKind.AwaitExpression)?.getParentIfKind(SyntaxKind.VariableDeclaration);
  if (!variable || !Node.isIdentifier(variable.getNameNode())) return [];
  const scope = (enclosingFunction(call) ?? call.getSourceFile()).getText();
  return readsBlindly(variable.getName(), scope) ? [factAt('unchecked-response', call, 'fetch')] : [];
}

/** `fetch` no lanza con un 404 o un 500: sin mirar `res.ok`, el error se usa como si fueran los datos. */
export function fetchResponseFacts(sf: SourceFile): Fact[] {
  if (!/\bfetch\(/.test(sf.getFullText())) return [];
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const callee = call.getExpression();
    if (!Node.isIdentifier(callee) || callee.getText() !== 'fetch' || isLocalName(callee)) return [];
    return [...chained(call), ...awaited(call)];
  });
}
