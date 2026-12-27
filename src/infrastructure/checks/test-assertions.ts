import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { functionName, functionsOf, nodesOf } from './ast';

/** `assert.equal(…)`, `expectUser(…)`, `repository.assertSaved(…)`, `cy.get(…).should(…)`. */
const ASSERTION = /^(expect|assert)([A-Z_]\w*)?$|^(should|verify|fail|unreachable)$/;
/** Testing Library falla si no encuentra el elemento: ya es una comprobación. */
export const FINDS_OR_FAILS = /^(get|find)(All)?By[A-Z]\w*$/;
/** `t.is(…)` y `t.equal(…)` de ava, tap y node:test. */
const RUNNER_ASSERT = /^t\.(assert|is|not|like|true|false|truthy|falsy|equal|same|ok|deepEqual|throws\w*|rejects|resolves|match|regex|snapshot)\b/;
const EXPECT = /^expect(\.(soft|poll|element))?$/;
const EXPLICIT_FAILURE = /^expect\.(fail|unreachable)$/;
const MAX_DEPTH = 3;

export interface Assertion {
  /** La llamada completa, con su comparador */
  call: CallExpression;
  /** Lo que recibe `expect` */
  subject?: Node;
  /** Comparador de un expect: `toBe`, `not.toBeNull`… */
  matcher?: string;
  expected?: Node;
}

/** Nombres de funciones importadas del proyecto que comprueban por su cuenta. */
export type AssertingImports = ReadonlySet<string>;

const rootOf = (node: Node): Node =>
  Node.isPropertyAccessExpression(node) || Node.isCallExpression(node) ? rootOf(node.getExpression()) : node;

export const calledName = (call: CallExpression): string => {
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) ? callee.getName() : callee.getText();
};

/** Sigue `expect(x).not.toBe(y)` desde el `expect` hasta la última llamada. */
function expectChain(start: CallExpression): Assertion {
  const names: string[] = [];
  let call = start;
  let node: Node = start;
  for (let parent = node.getParent(); parent; node = parent, parent = parent.getParent()) {
    if (Node.isPropertyAccessExpression(parent) && parent.getExpression() === node) names.push(parent.getName());
    else if (Node.isCallExpression(parent) && parent.getExpression() === node) call = parent;
    else break;
  }
  return { call, subject: start.getArguments()[0], matcher: names.join('.'), expected: call === start ? undefined : call.getArguments()[0] };
}

function assertionFrom(call: CallExpression): Assertion | undefined {
  const callee = call.getExpression();
  const text = callee.getText();
  if (EXPECT.test(text)) return expectChain(call);
  const root = rootOf(callee).getText();
  // `expect.any()` no comprueba nada, y el `.toBe()` ya se cuenta desde su expect.
  if (root === 'expect') return EXPLICIT_FAILURE.test(text) ? { call } : undefined;
  const isAssertion = [ASSERTION, FINDS_OR_FAILS].some((pattern) => pattern.test(calledName(call))) || ASSERTION.test(root) || RUNNER_ASSERT.test(text);
  return isAssertion ? { call } : undefined;
}

/** ¿Llama a un helper, del archivo o importado, que comprueba algo? */
function delegates(call: CallExpression, sf: SourceFile, imports: AssertingImports, depth: number): boolean {
  const name = rootOf(call.getExpression()).getText();
  if (imports.has(name)) return true;
  if (depth >= MAX_DEPTH) return false;
  return functionsOf(sf).some((fn) => functionName(fn) === name && findAssertions(fn, imports, depth + 1).length > 0);
}

export function findAssertions(scope: Node, imports: AssertingImports, depth = 0): Assertion[] {
  return scope.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((call) =>
    assertionFrom(call) ?? (delegates(call, scope.getSourceFile(), imports, depth) ? [{ call }] : []));
}

/** `const save = vi.fn()` y `const repo = { find: vi.fn() }`, tal como se llaman después. */
export function mockCallees(sf: SourceFile): Set<string> {
  const isMock = (node: Node | undefined) => /^(vi|jest|mock)\.fn\(/.test(node?.getText() ?? '');
  return new Set(nodesOf(sf, SyntaxKind.VariableDeclaration).flatMap((variable) => {
    const value = variable.getInitializer();
    if (isMock(value)) return [variable.getName()];
    if (!Node.isObjectLiteralExpression(value)) return [];
    return value.getProperties().filter(Node.isPropertyAssignment)
      .filter((property) => isMock(property.getInitializer())).map((property) => `${variable.getName()}.${property.getName()}`);
  }));
}
