import { CallExpression, Node, SyntaxKind } from 'ts-morph';
import { bodyWithoutCleanup, Fact, factAt, isEffect } from './ast';

/** Señales de que el efecto ya descarta respuestas viejas. */
const CANCELS = /AbortController|\.abort\(|cancell?ed|mounted|\b(active|isActive|ignore|stale|didCancel)\b/i;
/** Lecturas locales de permisos o flags: no compiten entre renders. */
const LOCAL_READ = /isEnabled|getPermission|checkPermission|hasHardware|isEnrolled/i;
const SETTER = /^set[A-Z]\w*$/;

/** Primer setState que se ejecuta después de esperar datos. */
function setterAfterAwait(fn: Node): string | undefined {
  const awaits = fn.getDescendantsOfKind(SyntaxKind.AwaitExpression);
  if (awaits.length === 0 || awaits.some((expression) => LOCAL_READ.test(expression.getText()))) return undefined;
  return fn.getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => call.getStart() > awaits[0].getStart())
    .map((call) => call.getExpression().getText())
    .find((callee) => SETTER.test(callee));
}

/** Con `[]` el efecto corre una sola vez: no hay dos respuestas que compitan. */
function runsOnce(call: CallExpression): boolean {
  const dependencies = call.getArguments()[1];
  return Node.isArrayLiteralExpression(dependencies) && dependencies.getElements().length === 0;
}

/** useEffect que hace await y luego setState sin cancelar: la respuesta lenta pisa a la nueva. */
export function effectRaces(call: CallExpression, callee: string): Fact[] {
  const body = isEffect(callee) ? bodyWithoutCleanup(call) : undefined;
  if (!body || runsOnce(call) || CANCELS.test(body.getText())) return [];
  const setters = [SyntaxKind.ArrowFunction, SyntaxKind.FunctionExpression, SyntaxKind.FunctionDeclaration]
    .flatMap((kind): Node[] => body.getDescendantsOfKind(kind))
    .filter((fn) => 'isAsync' in fn && typeof fn.isAsync === 'function' && fn.isAsync())
    .flatMap((fn) => setterAfterAwait(fn) ?? []);
  return setters.slice(0, 1).map((setter) => factAt('async-effect-race', call, setter));
}
