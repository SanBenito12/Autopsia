import { CallExpression, Expression, IfStatement, Node, Statement, SyntaxKind } from 'ts-morph';
import { ChangeKind } from '../../domain/test-strength';

export interface Draft {
  kind: ChangeKind;
  start: number;
  end: number;
  replacement: string;
  before: string;
  after: string;
}

const FLIPPED: Record<string, string> = {
  '===': '!==', '!==': '===', '==': '!=', '!=': '==', '<': '>=', '>=': '<', '>': '<=', '<=': '>',
};
const LOGIC: Record<string, string> = { '&&': '||', '||': '&&' };
const MATH: Record<string, string> = { '-': '+', '*': '/', '/': '*', '%': '*', '-=': '+=', '*=': '/=', '/=': '*=' };
/** Con texto, + une en lugar de sumar: solo se cambia si hay un número a la vista. */
const SUM: Record<string, string> = { '+': '-', '+=': '-=' };

const MAX_SHOWN = 72;

/** Una línea, con lo suficiente para reconocer el código. */
const summary = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > MAX_SHOWN ? `${flat.slice(0, MAX_SHOWN - 1)}…` : flat;
};

const ROUTE_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all', 'on']);
const REGISTRATION = new Set(['route', 'mount', 'basePath', 'listen', 'serve', 'use', 'config']);
const RESPONSE_METHODS = new Set(['json', 'text', 'html', 'body', 'newResponse', 'status', 'sendStatus']);
/** Quitar esto no cambia lo que la API hace, solo cómo se registra o se transporta. */
const INCIDENTAL_MIDDLEWARE = /logg|morgan|cors|compress|helmet|headers|prettyjson|timing|etag|poweredby|requestid|rout(er|es?)$/i;

const replaced = (node: Node, kind: ChangeKind, replacement: string): Draft =>
  ({ kind, start: node.getStart(), end: node.getEnd(), replacement, before: summary(node.getText()), after: summary(replacement) });

const removed = (kind: ChangeKind, [start, end]: [number, number], before: string): Draft =>
  ({ kind, start, end, replacement: '', before: summary(before), after: '' });

const methodOf = (call: CallExpression): string | undefined => {
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) ? callee.getName() : undefined;
};

const receiverOf = (call: CallExpression): Expression | undefined => {
  const callee = call.getExpression();
  return Node.isPropertyAccessExpression(callee) ? callee.getExpression() : undefined;
};

const isPath = (node: Node | undefined): boolean => Node.isStringLiteral(node) && /^(\/|\*|$)/.test(node.getLiteralText());
const isRoute = (call: CallExpression): boolean => ROUTE_METHODS.has(methodOf(call) ?? '') && isPath(call.getArguments()[0]);

/** La condición contraria, escrita como la escribiría una persona. */
function opposite(condition: Expression): string {
  if (Node.isBinaryExpression(condition)) {
    const flipped = FLIPPED[condition.getOperatorToken().getText()];
    if (flipped) return `${condition.getLeft().getText()} ${flipped} ${condition.getRight().getText()}`;
  }
  if (Node.isPrefixUnaryExpression(condition) && condition.getOperatorToken() === SyntaxKind.ExclamationToken) return condition.getOperand().getText();
  return Node.isIdentifier(condition) || Node.isCallExpression(condition) || Node.isPropertyAccessExpression(condition)
    ? `!${condition.getText()}` : `!(${condition.getText()})`;
}

const EXITS = [SyntaxKind.ThrowStatement, SyntaxKind.ReturnStatement, SyntaxKind.ContinueStatement];

/** `if (!user) throw …`: una comprobación que corta el paso. */
function isGuard(node: IfStatement): boolean {
  if (node.getElseStatement()) return false;
  const then = node.getThenStatement();
  const last: Statement | undefined = Node.isBlock(then) ? then.getStatements().at(-1) : then;
  return !!last && EXITS.includes(last.getKind());
}

function branches(node: Node): Draft[] {
  if (Node.isConditionalExpression(node)) return [replaced(node.getCondition(), 'condition', opposite(node.getCondition()))];
  if (!Node.isIfStatement(node)) return [];
  const condition = node.getExpression();
  if (!isGuard(node)) return [replaced(condition, 'condition', opposite(condition))];
  return [{ ...replaced(condition, 'guard', 'false'), before: summary(node.getText()), after: '' }];
}

/** La condición entera de un if ya se cambia en `branches`. */
const isWholeCondition = (node: Node): boolean => {
  const parent = node.getParent();
  return (Node.isIfStatement(parent) && parent.getExpression() === node) || (Node.isConditionalExpression(parent) && parent.getCondition() === node);
};

function operators(node: Node): Draft[] {
  if (!Node.isBinaryExpression(node)) return [];
  const token = node.getOperatorToken().getText();
  const [left, right] = [node.getLeft().getText(), node.getRight().getText()];
  const swap = (kind: ChangeKind, operator: string) => [replaced(node, kind, `${left} ${operator} ${right}`)];
  if (LOGIC[token]) return swap('logic', LOGIC[token]);
  if (FLIPPED[token]) return isWholeCondition(node) ? [] : swap('comparison', FLIPPED[token]);
  if (MATH[token]) return swap('math', MATH[token]);
  const hasNumber = [node.getLeft(), node.getRight()].some(Node.isNumericLiteral);
  return SUM[token] && hasNumber ? swap('math', SUM[token]) : [];
}

function booleans(node: Node): Draft[] {
  if (!Node.isTrueLiteral(node) && !Node.isFalseLiteral(node)) return [];
  const parent = node.getParent();
  const isValue = Node.isReturnStatement(parent) || Node.isArrowFunction(parent) || Node.isPropertyAssignment(parent)
    || Node.isVariableDeclaration(parent) || Node.isBinaryExpression(parent);
  return isValue ? [replaced(node, 'boolean', Node.isTrueLiteral(node) ? 'false' : 'true')] : [];
}

/** Una respuesta vacía delata al test que solo mira que "haya algo". */
function emptied(node: Node): Draft[] {
  const isObject = Node.isObjectLiteralExpression(node) && node.getProperties().length > 0;
  const isArray = Node.isArrayLiteralExpression(node) && node.getElements().length > 0;
  if (!isObject && !isArray) return [];
  const owner = Node.isParenthesizedExpression(node.getParent()) ? node.getParentOrThrow() : node;
  const parent = owner.getParent();
  const isAnswer = Node.isReturnStatement(parent) || (Node.isArrowFunction(parent) && parent.getBody() === owner)
    || (Node.isCallExpression(parent) && methodOf(parent) === 'json' && parent.getArguments()[0] === owner);
  return isAnswer ? [replaced(node, 'empty', isObject ? '{}' : '[]')] : [];
}

const otherStatus = (code: number): string => {
  if (code === 200) return '500';
  return code < 400 ? '200' : '500';
};

function statusCodes(node: Node): Draft[] {
  if (!Node.isNumericLiteral(node)) return [];
  const code = node.getLiteralValue();
  if (code < 200 || code > 599) return [];
  const parent = node.getParent();
  const isResponse = Node.isCallExpression(parent) && RESPONSE_METHODS.has(methodOf(parent) ?? '');
  const isException = Node.isNewExpression(parent) && /Exception|Error$/.test(parent.getExpression().getText());
  return isResponse || isException ? [replaced(node, 'status', code === 500 ? '200' : otherStatus(code))] : [];
}

function middlewareIn(call: CallExpression): Draft[] {
  const args = call.getArguments();
  const isRemovable = (node: Node) => !INCIDENTAL_MIDDLEWARE.test((Node.isCallExpression(node) ? node.getExpression() : node).getText());
  if (methodOf(call) === 'use') {
    const guards = args.filter((arg) => !Node.isStringLiteral(arg));
    const receiver = receiverOf(call);
    return receiver && guards.length > 0 && guards.every(isRemovable)
      ? [removed('middleware', [receiver.getEnd(), call.getEnd()], guards.map((guard) => guard.getText()).join(', '))] : [];
  }
  if (!isRoute(call)) return [];
  return args.slice(1, -1).flatMap((arg, index) =>
    isRemovable(arg) ? [removed('middleware', [args[index].getEnd(), arg.getEnd()], arg.getText())] : []);
}

function calls(node: Node): Draft[] {
  if (!Node.isCallExpression(node)) return [];
  const receiver = receiverOf(node);
  const drops = methodOf(node) === 'filter' && receiver && node.getArguments()[0]?.getText() !== 'Boolean';
  return [
    ...middlewareIn(node),
    ...(drops ? [removed('filter', [receiver.getEnd(), node.getEnd()], node.getText().slice(receiver.getText().length))] : []),
  ];
}

/** `await repository.save(user);`: si nadie nota que falta, nadie comprueba que se guarda. */
function effects(node: Node): Draft[] {
  if (!Node.isExpressionStatement(node)) return [];
  const expression = node.getExpression();
  const call = Node.isAwaitExpression(expression) ? expression.getExpression() : expression;
  if (!Node.isCallExpression(call) || Node.isSuperExpression(call.getExpression()) || isRoute(call)) return [];
  if (REGISTRATION.has(methodOf(call) ?? call.getExpression().getText())) return [];
  // Una función en línea ya aporta sus propios cambios.
  if (call.getArguments().some((arg) => Node.isArrowFunction(arg) || Node.isFunctionExpression(arg))) return [];
  return [{ ...replaced(node, 'call', ';'), after: '' }];
}

export const OPERATORS: ((node: Node) => Draft[])[] = [branches, operators, booleans, emptied, statusCodes, calls, effects];
