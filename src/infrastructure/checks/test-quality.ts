import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { Fact, factAt, FunctionNode, isFunctionNode, nodesOf, shorten } from './ast';
import { Assertion, AssertingImports, calledName, findAssertions, FINDS_OR_FAILS, mockCallees } from './test-assertions';

const TEST_CALL = /^([fx]?it|[fx]?test|[fx]?describe|suite)((\.\w+)*)$/;
const CASE = /^[fx]?(it|test)$/;
const CONTAINER = /\.(describe|step)\b/;
const SKIPPED = /^x|\.skip\b/;
const ONLY = /^f|\.only\b/;
/** Solo dicen que hay algo: un valor equivocado también pasa. */
const WEAK_MATCHERS = new Set(['toBeDefined', 'toBeTruthy', 'not.toBeNull', 'not.toBeUndefined', 'not.toBeFalsy']);
const EQUALITY = new Set(['toBe', 'toEqual', 'toStrictEqual']);
/** Con estos nombres, "verdadero" es la respuesta exacta. */
const YES_NO = /^(is|has|can|should|includes?|some|every|exists?|test|match(es)?|startsWith|endsWith|ok|success|valid)(?![a-z])/;
const PARTIAL_MOCK = /importActual|requireActual|importOriginal|spy:\s*true/;

interface TestCase {
  name: string;
  call: CallExpression;
  /** `it`, `it.skip`, `describe.only`… */
  callee: string;
  body: FunctionNode;
}

/** `it('…')`, `it.each(tabla)('…')` y `it.each`…`('…')` se leen igual. */
function runnerName(call: CallExpression): string {
  const callee = call.getExpression();
  if (Node.isCallExpression(callee)) return callee.getExpression().getText();
  return Node.isTaggedTemplateExpression(callee) ? callee.getTag().getText() : callee.getText();
}

const isText = (node: Node | undefined): boolean =>
  Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node) || Node.isTemplateExpression(node);

function testCases(sf: SourceFile): TestCase[] {
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const callee = runnerName(call);
    const [title, ...rest] = call.getArguments();
    const body = rest.find(isFunctionNode);
    if (!TEST_CALL.test(callee) || !isText(title) || !body) return [];
    return [{ name: shorten(title.getText().slice(1, -1)), call, callee, body }];
  });
}

const isCase = ({ callee }: TestCase): boolean => CASE.test(callee.split('.')[0]) && !CONTAINER.test(callee);
const contains = (outer: Node | undefined, inner: Node): boolean => !!outer && outer.getPos() <= inner.getPos() && inner.getEnd() <= outer.getEnd();

const isLiteral = (node: Node): boolean =>
  Node.isStringLiteral(node) || Node.isNumericLiteral(node) || Node.isTrueLiteral(node) || Node.isFalseLiteral(node) || Node.isNullLiteral(node);

/** `expect(true).toBe(true)`. En cambio `expect(true).toBe(false)` se escribe para fallar a propósito. */
function isTautology({ call, subject, matcher = '', expected }: Assertion): boolean {
  if (!subject) return /^assert(\.ok)?$/.test(call.getExpression().getText()) && call.getArguments()[0]?.getText() === 'true';
  if (EQUALITY.has(matcher)) {
    const isFixed = isLiteral(subject) || Node.isIdentifier(subject) || Node.isPropertyAccessExpression(subject);
    return isFixed && subject.getText() === expected?.getText();
  }
  return WEAK_MATCHERS.has(matcher) && isLiteral(subject) && !/^(false|null|0|''|"")$/.test(subject.getText());
}

function isWeak({ subject, matcher = '' }: Assertion): boolean {
  if (!subject || !WEAK_MATCHERS.has(matcher)) return false;
  const value = Node.isAwaitExpression(subject) ? subject.getExpression() : subject;
  const name = Node.isCallExpression(value) ? calledName(value) : value.getText().split('.').pop() ?? '';
  const isAnswer = YES_NO.test(name) || Node.isBinaryExpression(value) || Node.isPrefixUnaryExpression(value);
  return !FINDS_OR_FAILS.test(name) && !(isAnswer && matcher === 'toBeTruthy');
}

/** El valor comprobado, siguiendo `const result = await repo.find()` dentro del test. */
function sourceOf(subject: Node | undefined, body: FunctionNode): Node | undefined {
  const variable = Node.isIdentifier(subject)
    ? body.getDescendantsOfKind(SyntaxKind.VariableDeclaration).find((declaration) => declaration.getName() === subject.getText())
    : undefined;
  const value = variable ? variable.getInitializer() : subject;
  return Node.isAwaitExpression(value) ? value.getExpression() : value;
}

/** El catch se queda con el fallo del expect y el test termina en verde. */
function isSwallowed({ call }: Assertion, body: FunctionNode, imports: AssertingImports): boolean {
  return body.getDescendantsOfKind(SyntaxKind.TryStatement).some((statement) => {
    const clause = statement.getCatchClause();
    if (!clause || !contains(statement.getTryBlock(), call)) return false;
    const reacts = clause.getDescendantsOfKind(SyntaxKind.ThrowStatement).length > 0 || /\b(done|reject)\(/.test(clause.getText());
    return !reacts && findAssertions(clause, imports).length === 0;
  });
}

/** Dentro de un catch o de un if que no comprueba nada en su otra rama. */
function mayNotRun({ call }: Assertion, body: FunctionNode, all: Assertion[]): boolean {
  const covers = (branch: Node | undefined) => all.some((other) => contains(branch, other.call));
  return body.getDescendantsOfKind(SyntaxKind.CatchClause).some((clause) => contains(clause, call)) ||
    body.getDescendantsOfKind(SyntaxKind.IfStatement).some((statement) => {
      const branches = [statement.getThenStatement(), statement.getElseStatement()];
      return branches.some((branch) => contains(branch, call)) && !branches.every(covers);
    });
}

function caseFacts({ name, call, body }: TestCase, mocks: Set<string>, imports: AssertingImports): Fact[] {
  const found = findAssertions(body, imports);
  const canThrow = body.getDescendantsOfKind(SyntaxKind.ThrowStatement).length > 0;
  if (found.length === 0) return canThrow ? [] : [factAt('test-no-assert', call, name)];

  const isCounted = /expect\.(assertions|hasAssertions)\(/.test(body.getText());
  const useless = found.filter(isTautology);
  const mocked = found.filter(({ subject }) => {
    const value = sourceOf(subject, body);
    return Node.isCallExpression(value) && mocks.has(value.getExpression().getText());
  });
  const swallowed = found.find((assertion) => isSwallowed(assertion, body, imports));
  return [
    ...useless.map((assertion) => factAt('test-tautology', assertion.call, shorten(assertion.call.getText()))),
    ...mocked.map((assertion) => factAt('test-asserts-mock', assertion.call, shorten(assertion.call.getText()))),
    ...(swallowed ? [factAt('test-swallowed', swallowed.call, name)] : []),
    ...(!isCounted && !canThrow && found.every((assertion) => mayNotRun(assertion, body, found)) ? [factAt('test-conditional', call, name)] : []),
    ...(useless.length === 0 && found.every(isWeak) ? [factAt('test-weak', call, name)] : []),
  ];
}

const baseName = (file: string): string => file.replace(/^.*[\\/]/, '').replace(/\.[cm]?[jt]sx?$/i, '');

/** `vi.mock('./users.service')` dentro de `users.service.test.ts`. */
function mockedSubjects(sf: SourceFile): Fact[] {
  const subject = baseName(sf.getFilePath()).replace(/\.(test|spec)$/i, '');
  return nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const target = call.getArguments()[0];
    if (!/^(vi|jest)\.(mock|doMock)$/.test(call.getExpression().getText()) || !Node.isStringLiteral(target)) return [];
    const isOwn = /^[.@~]/.test(target.getLiteralValue()) && baseName(target.getLiteralValue()) === subject;
    return isOwn && !PARTIAL_MOCK.test(call.getText()) ? [factAt('test-mocked-subject', call, target.getText())] : [];
  });
}

/** Pruebas que se ejecutan: las desactivadas no cuentan. */
export const countTests = (sf: SourceFile): number =>
  testCases(sf).filter((test) => isCase(test) && !SKIPPED.test(test.callee)).length;

/** Tests que salen en verde sin demostrar que el código funciona. */
export function testQualityFacts(sf: SourceFile, imports: AssertingImports): Fact[] {
  const cases = testCases(sf);
  const mocks = mockCallees(sf);
  const switched = cases.flatMap(({ call, callee, name }) => {
    if (SKIPPED.test(callee)) return [factAt('test-skipped', call, name)];
    return ONLY.test(callee) ? [factAt('test-only', call, callee)] : [];
  });
  const active = cases.filter((test) => isCase(test) && !SKIPPED.test(test.callee));
  return [...switched, ...mockedSubjects(sf), ...active.flatMap((test) => caseFacts(test, mocks, imports))]
    .sort((a, b) => a.line - b.line);
}
