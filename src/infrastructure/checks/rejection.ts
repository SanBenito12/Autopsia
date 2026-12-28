import { CallExpression, Node, SyntaxKind } from 'ts-morph';
import { forEachOwn, FunctionNode, isFunctionNode, isGuardedByCatch, nodesOf } from './ast';
import { functionsBehind, unwrap } from './callees';

/** Llamadas de TanStack Query que gestionan sus errores en el estado de la query. */
const SELF_CONTAINED = new Set(['invalidateQueries', 'refetch', 'prefetchQuery', 'cancelQueries', 'refetchQueries']);
/** Más allá deja de compensar: se responde que no se sabe. */
const MAX_FUNCTIONS = 60;

type Seen = Set<Node>;

/** Valor que se puede esperar con await; un `any` podría serlo, así que cuenta. */
function mayBePromise(node: Node): boolean {
  const type = node.getType();
  return type.isAny() || type.isUnknown() || [type, ...type.getUnionTypes()].some((part) => part.getProperty('then') !== undefined);
}

/** Un handler que vuelve a lanzar no atiende el error: solo lo cambia. */
function rethrows(handler: Node | undefined): boolean {
  if (!handler || !isFunctionNode(handler)) return false;
  let throws = false;
  forEachOwn(handler, (node) => { if (Node.isThrowStatement(node) && !isGuardedByCatch(node, handler)) throws = true; });
  return throws;
}

/** `.finally(() => setBusy(null))` sin los tipos de la librería instalados: no saber qué devuelve no es indicio de que falle. */
function isUntypedCleanup(method: string, handler: Node | undefined): boolean {
  if (method !== 'finally' || !Node.isArrowFunction(handler)) return false;
  const body = handler.getBody();
  return !Node.isBlock(body) && !Node.isAwaitExpression(body) && body.getType().isAny();
}

function chainIsSafe(call: CallExpression, seen: Seen): boolean | undefined {
  const callee = call.getExpression();
  if (!Node.isPropertyAccessExpression(callee)) return undefined;
  const [first, second] = call.getArguments();
  const method = callee.getName();
  if (method === 'catch') return !rethrows(first);
  if (method === 'then' && second) return !rethrows(second);
  if (method !== 'then' && method !== 'finally') return SELF_CONTAINED.has(method) ? true : undefined;
  const followUp = unwrap(first);
  if (!neverRejects(callee.getExpression(), seen)) return false;
  return !followUp || !isFunctionNode(followUp) || isUntypedCleanup(method, followUp) || functionNeverRejects(followUp, seen);
}

/** `Promise.allSettled` no falla nunca; `Promise.all`, solo si no falla ninguna. */
function combinatorIsSafe(call: CallExpression, seen: Seen): boolean | undefined {
  const method = /^Promise\.(\w+)$/.exec(call.getExpression().getText())?.[1];
  if (method === undefined) return undefined;
  if (method === 'allSettled') return true;
  const argument = unwrap(call.getArguments()[0]);
  if (method === 'resolve') return !argument || neverRejects(argument, seen);
  return method !== 'reject' && Node.isArrayLiteralExpression(argument) && argument.getElements().every((item) => neverRejects(item, seen));
}

/** Cada `await`, `throw` y promesa devuelta está protegido o no puede fallar. */
function bodyIsSafe(fn: FunctionNode, seen: Seen): boolean {
  const body = fn.getBody();
  let isSafe = Node.isBlock(body) || !body || neverRejects(body, seen);
  forEachOwn(fn, (node) => {
    if (!isSafe) return;
    const returned = Node.isReturnStatement(node) ? node.getExpression() : undefined;
    if (returned) isSafe = isGuardedAwait(returned, fn) || (isPlain(returned) && isGuardedByCatch(node, fn)) || neverRejects(returned, seen);
    else if (Node.isThrowStatement(node)) isSafe = isGuardedByCatch(node, fn);
    else if (Node.isAwaitExpression(node)) isSafe = isGuardedByCatch(node, fn) || neverRejects(node.getExpression(), seen);
    else if (Node.isForOfStatement(node) && node.isAwaited()) isSafe = isGuardedByCatch(node, fn);
  });
  return isSafe;
}

/** `return await f()` dentro del try sí queda cubierto por su catch; `return f()`, no. */
const isGuardedAwait = (node: Node, fn: FunctionNode): boolean => Node.isAwaitExpression(unwrap(node)) && isGuardedByCatch(node, fn);

/** `JSON.parse` devuelve `any`, pero nunca una promesa: dentro del try, su fallo lo atiende el catch. */
function isPlain(node: Node): boolean {
  const value = unwrap(node);
  if (Node.isConditionalExpression(value)) return isPlain(value.getWhenTrue()) && isPlain(value.getWhenFalse());
  return !!value && (!mayBePromise(value) || (Node.isCallExpression(value) && value.getExpression().getText() === 'JSON.parse'));
}

function functionNeverRejects(fn: FunctionNode, seen: Seen): boolean {
  if (seen.has(fn)) return true; // Se está comprobando más arriba: la recursión no añade otra forma de fallar.
  if (seen.size >= MAX_FUNCTIONS) return false;
  seen.add(fn);
  return bodyIsSafe(fn, seen);
}

function callNeverRejects(call: CallExpression, seen: Seen): boolean {
  const known = combinatorIsSafe(call, seen) ?? chainIsSafe(call, seen);
  if (known !== undefined) return known;
  const functions = functionsBehind(call.getExpression());
  return !!functions && functions.every((fn) => functionNeverRejects(fn, seen));
}

/** Una promesa guardada: `const request = load()` o `inFlight.current = load()`. Vale lo que valga todo lo que se guardó. */
function storedNeverRejects(node: Node, seen: Seen): boolean {
  if (Node.isIdentifier(node)) {
    const declaration = node.getSymbol()?.getValueDeclaration();
    const initial = Node.isVariableDeclaration(declaration) && declaration.getVariableStatement()?.getDeclarationKind() === 'const' ? declaration.getInitializer() : undefined;
    return !!initial && neverRejects(initial, seen);
  }
  if (!Node.isPropertyAccessExpression(node) || node.getName() !== 'current') return false;
  const stored = nodesOf(node.getSourceFile(), SyntaxKind.BinaryExpression)
    .filter((assignment) => assignment.getOperatorToken().getText() === '=' && assignment.getLeft().getText() === node.getText());
  return stored.length > 0 && stored.every((assignment) => neverRejects(assignment.getRight(), seen));
}

/** ¿Se puede demostrar que esta promesa no falla nunca? Ante la duda, no. */
export function neverRejects(node: Node, seen: Seen = new Set()): boolean {
  const value = unwrap(node);
  if (!value) return false;
  if (Node.isAwaitExpression(value)) return neverRejects(value.getExpression(), seen);
  if (Node.isConditionalExpression(value)) return neverRejects(value.getWhenTrue(), seen) && neverRejects(value.getWhenFalse(), seen);
  if (Node.isCallExpression(value) && callNeverRejects(value, seen)) return true;
  if (Node.isNewExpression(value) && value.getExpression().getText() === 'Promise') return resolvesOnly(value.getArguments()[0]);
  return !mayBePromise(value) || storedNeverRejects(value, seen);
}

/** `new Promise((resolve) => …)`: sin pedir `reject`, solo podría fallar con un throw. */
function resolvesOnly(executor: Node | undefined): boolean {
  if (!executor || !isFunctionNode(executor)) return false;
  const isAsync = 'isAsync' in executor && executor.isAsync();
  return !isAsync && executor.getParameters().length < 2 && !rethrows(executor);
}
