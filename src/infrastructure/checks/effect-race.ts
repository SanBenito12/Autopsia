import { CallExpression, Node, SyntaxKind } from 'ts-morph';
import { bodyWithoutCleanup, Fact, factAt, isEffect, isFunctionNode } from './ast';

/** Señales de que el efecto ya descarta respuestas viejas. */
const CANCELS = /AbortController|\.abort\(|cancell?ed|mounted|\b(active|isActive|ignore|stale|didCancel)\b/i;
/** Lecturas locales de permisos o flags: no compiten entre renders. */
const LOCAL_READ = /isEnabled|getPermission|checkPermission|hasHardware|isEnrolled/i;
const SETTER = /^set(?!Up[A-Z]|Timeout|Interval)[A-Z]\w*$/;

/** Primer setState que se ejecuta después de esperar datos. */
function setterAfterAwait(fn: Node): string | undefined {
  const awaits = fn.getDescendantsOfKind(SyntaxKind.AwaitExpression);
  if (awaits.length === 0 || awaits.some((expression) => LOCAL_READ.test(expression.getText()))) return undefined;
  return fn.getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter((call) => call.getStart() > awaits[0].getStart())
    .map((call) => call.getExpression().getText())
    .find((callee) => SETTER.test(callee));
}

/** `.then(setItems)` o `.then((data) => { setItems(data); })` */
function setterInThen(body: Node): string[] {
  return body.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((call) => {
    const callee = call.getExpression();
    const handler = Node.isPropertyAccessExpression(callee) && callee.getName() === 'then' ? call.getArguments()[0] : undefined;
    if (!handler || LOCAL_READ.test(callee.getText()) || /^import\(/.test(callee.getText())) return [];
    if (SETTER.test(handler.getText())) return [handler.getText()];
    if (!isFunctionNode(handler)) return [];
    return handler.getDescendantsOfKind(SyntaxKind.CallExpression).map((inner) => inner.getExpression().getText()).filter((name) => SETTER.test(name)).slice(0, 1);
  });
}

/** Un id, un filtro o un texto cambian; un repositorio inyectado o una función memorizada, casi nunca. */
function isChangingValue(dependency: Node): boolean {
  const type = dependency.getType();
  const parts = type.isUnion() ? type.getUnionTypes() : [type];
  return parts.some((part) => part.isAny() || part.isUnknown() || part.isString() || part.isNumber() || part.isStringLiteral() || part.isNumberLiteral());
}

/** Lo que se pide cambia con las dependencias: solo así una respuesta vieja puede pisar a la nueva. */
function asksForChangingData(call: CallExpression, body: Node): boolean {
  const dependencies = call.getArguments()[1];
  if (!Node.isArrayLiteralExpression(dependencies)) return true;
  const sent = body.getDescendantsOfKind(SyntaxKind.CallExpression).flatMap((inner) => inner.getArguments()).map((argument) => argument.getText());
  return dependencies.getElements().some((dependency) => isChangingValue(dependency) && sent.some((text) => text.includes(dependency.getText())));
}

/** useEffect que espera datos y luego hace setState sin cancelar: la respuesta lenta pisa a la nueva. */
export function effectRaces(call: CallExpression, callee: string): Fact[] {
  const body = isEffect(callee) ? bodyWithoutCleanup(call) : undefined;
  if (!body || CANCELS.test(body.getText()) || !asksForChangingData(call, body)) return [];
  const setters = [SyntaxKind.ArrowFunction, SyntaxKind.FunctionExpression, SyntaxKind.FunctionDeclaration]
    .flatMap((kind): Node[] => body.getDescendantsOfKind(kind))
    .filter((fn) => 'isAsync' in fn && typeof fn.isAsync === 'function' && fn.isAsync())
    .flatMap((fn) => setterAfterAwait(fn) ?? []);
  return [...setters, ...setterInThen(body)].slice(0, 1).map((setter) => factAt('async-effect-race', call, setter));
}
