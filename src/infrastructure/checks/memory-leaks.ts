import { CallExpression, Node, PropertyAccessExpression, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, definitionsOf, enclosingFunction, Fact, factAt, FunctionNode, isLocalName, nodesOf, shorten } from './ast';
import { assignedHandle, cleanupCalls, listHandle, ownerEffect, returnsOf, sameHandle } from './effect-cleanup';

const SUBSCRIPTIONS = new Set(['addEventListener', 'addListener', 'subscribe', 'watchPositionAsync', 'onAuthStateChange']);

function timerName(call: CallExpression): string | undefined {
  const callee = call.getExpression();
  const name = callee.getText().match(/^(?:window\.|globalThis\.)?((?:set|clear)(?:Interval|Timeout))$/)?.[1];
  if (!name || (Node.isIdentifier(callee) && isLocalName(callee))) return undefined;
  return name;
}

function timerLeaks(sf: SourceFile) {
  const clears = nodesOf(sf, SyntaxKind.CallExpression).filter(call => timerName(call)?.startsWith('clear'));
  return (call: CallExpression): Fact[] => {
    const timer = timerName(call);
    if (!timer?.startsWith('set')) return [];
    const effect = ownerEffect(call);
    // Fuera de un efecto, setTimeout corre una vez y se libera solo: no se acumula.
    // Un setInterval fuera de toda función vive lo mismo que la app, a propósito.
    if (!effect && (timer === 'setTimeout' || !enclosingFunction(call))) return [];
    const handle = assignedHandle(call);
    const candidates = effect ? cleanupCalls(effect) : clears;
    const clear = timer.replace('set', 'clear');
    const cleaned = candidates.some(c => timerName(c) === clear && sameHandle(handle, c.getArguments()[0]))
      || (!!effect && candidates.some(c => clearsEach(c, listHandle(call), clear)));
    if (cleaned) return [];
    // Sin React no hay nada que se desmonte: el intervalo dura lo que el proceso, salvo que la función se repita.
    if (!effect && !/\bfrom\s+['"]react['"]|require\(['"]react['"]\)/.test(sf.getFullText())) return [factAt('open-interval', call, timer)];
    // Un intervalo en un efecto se acumula en cada montaje; un setTimeout corre una vez y termina.
    return [factAt('timer-leak', call, timer, timer === 'setTimeout' ? 'suggestion' : effect && 'confirmed')];
  };
}

/** `timers.forEach(clearTimeout)` o `timers.forEach(t => clearTimeout(t))` */
const clearsEach = (call: CallExpression, list: Node | undefined, clear: string): boolean =>
  callsMethod(call, list, ['forEach']) && !!call.getArguments()[0]?.getText().includes(clear);

function callsMethod(call: CallExpression, resource: Node | undefined, methods: string[]): boolean {
  const fn = call.getExpression();
  return Node.isPropertyAccessExpression(fn) && methods.includes(fn.getName()) && sameHandle(resource, fn.getExpression());
}

function animationLeaks(call: CallExpression, callee: string): Fact[] {
  if (callee !== 'Animated.loop') return [];
  const effect = ownerEffect(call);
  if (!effect) return [];
  const handle = assignedHandle(call);
  const parent = call.getParent();
  const started = Node.isPropertyAccessExpression(parent) && parent.getName() === 'start' && Node.isCallExpression(parent.getParent())
    || effect.getDescendantsOfKind(SyntaxKind.CallExpression).some(c => callsMethod(c, handle, ['start']));
  const stopped = cleanupCalls(effect).some(c => callsMethod(c, handle, ['stop', 'reset']));
  return started && !stopped ? [factAt('animation-leak', call, callee)] : [];
}

function removesListener(add: CallExpression, remove: CallExpression): boolean {
  const target = add.getExpression();
  if (!Node.isPropertyAccessExpression(target)) return false;
  const [event, callback] = add.getArguments();
  const [removedEvent, removed] = remove.getArguments();
  // Algunos emisores devuelven el listener al añadirlo y es eso lo que se quita después.
  return callsMethod(remove, target.getExpression(), ['removeEventListener', 'removeListener', 'off'])
    && sameHandle(event, removedEvent)
    && (sameHandle(callback, removed) || sameHandle(assignedHandle(add), removed));
}

/** `addEventListener('x', fn, { signal })` con un `controller.abort()` en la limpieza. */
function abortsListener(add: CallExpression, cleanup: CallExpression): boolean {
  const options = add.getArguments()[2];
  const stop = cleanup.getExpression();
  return Node.isObjectLiteralExpression(options) && !!options.getProperty('signal')
    && Node.isPropertyAccessExpression(stop) && stop.getName() === 'abort';
}

/** El efecto crea el elemento y la limpieza lo quita entero: sus listeners se van con él. */
function discardsEmitter(add: CallExpression, effect: FunctionNode, cleanup: CallExpression): boolean {
  const target = add.getExpression();
  const emitter = Node.isPropertyAccessExpression(target) ? target.getExpression() : undefined;
  if (callsMethod(cleanup, emitter, ['removeAllListeners'])) return true;
  const isOwn = !!emitter && definitionsOf(emitter).some((definition) => definition.getAncestors().includes(effect));
  return isOwn && callsMethod(cleanup, emitter, ['remove', 'destroy', 'dispose', 'close', 'disconnect']);
}

/** Lo que devuelve ya es la función de limpieza, como `navigation.addListener` de React Navigation. */
function returnsCleanup(call: CallExpression, target: PropertyAccessExpression): boolean {
  return target.getName() === 'subscribe'
    || /\bnavigat(ion|or|ionRef)$/i.test(target.getExpression().getText())
    || call.getReturnType().getCallSignatures().length > 0;
}

function listenerLeaks(call: CallExpression, callee: string): Fact[] {
  const target = call.getExpression();
  if (!Node.isPropertyAccessExpression(target) || !SUBSCRIPTIONS.has(target.getName())) return [];
  const effect = ownerEffect(call);
  if (!effect) return [];
  const handle = assignedHandle(call);
  const direct = returnsOf(effect).some(value => value === call || sameHandle(handle, value));
  if (direct && returnsCleanup(call, target)) return [];
  const cleaned = cleanupCalls(effect).some(c => sameHandle(handle, c.getExpression())
    || callsMethod(c, handle, ['remove', 'unsubscribe', 'dispose']) || removesListener(call, c)
    || abortsListener(call, c) || discardsEmitter(call, effect, c));
  return cleaned ? [] : [factAt('listener-leak', call, shorten(callee))];
}

export const memoryLeakFacts = (sf: SourceFile): Fact[] => checkCalls(sf, [timerLeaks(sf), animationLeaks, listenerLeaks]);
