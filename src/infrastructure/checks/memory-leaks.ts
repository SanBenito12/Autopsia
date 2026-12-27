import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, Fact, factAt, isLocalName, nodesOf, shorten } from './ast';
import { assignedHandle, cleanupCalls, ownerEffect, returnsOf, sameHandle } from './effect-cleanup';

const SUBSCRIPTIONS = new Set(['addEventListener', 'addListener', 'subscribe', 'watchPositionAsync', 'onAuthStateChange']);
const UI_OR_HOOK_FILE = /\.(tsx|jsx)$|\/use[A-Z]\w*\.(ts|tsx|js|jsx)$/;

function timerName(call: CallExpression): string | undefined {
  const callee = call.getExpression();
  const name = callee.getText().match(/^(?:window\.|globalThis\.)?((?:set|clear)(?:Interval|Timeout))$/)?.[1];
  if (!name || (Node.isIdentifier(callee) && isLocalName(callee))) return undefined;
  return name;
}

function timerLeaks(sf: SourceFile) {
  const ui = UI_OR_HOOK_FILE.test(sf.getFilePath().replace(/\\/g, '/'));
  const clears = nodesOf(sf, SyntaxKind.CallExpression).filter(call => timerName(call)?.startsWith('clear'));
  return (call: CallExpression): Fact[] => {
    const timer = timerName(call);
    if (!timer?.startsWith('set')) return [];
    const effect = ownerEffect(call);
    if (timer === 'setTimeout' && !effect && (!ui || inPromise(call))) return [];
    const handle = assignedHandle(call);
    const candidates = effect ? cleanupCalls(effect) : clears;
    const clear = timer.replace('set', 'clear');
    const cleaned = candidates.some(c => timerName(c) === clear && sameHandle(handle, c.getArguments()[0]));
    return cleaned ? [] : [factAt('timer-leak', call, timer)];
  };
}

const inPromise = (call: CallExpression) =>
  !!call.getFirstAncestor(a => Node.isNewExpression(a) && a.getExpression().getText() === 'Promise');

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
  const methods = target.getName() === 'addEventListener' ? ['removeEventListener'] : ['removeListener', 'off'];
  return callsMethod(remove, target.getExpression(), methods)
    && [0, 1].every(i => sameHandle(add.getArguments()[i], remove.getArguments()[i]));
}

function listenerLeaks(call: CallExpression, callee: string): Fact[] {
  const target = call.getExpression();
  if (!Node.isPropertyAccessExpression(target) || !SUBSCRIPTIONS.has(target.getName())) return [];
  const effect = ownerEffect(call);
  if (!effect) return [];
  const handle = assignedHandle(call);
  const direct = returnsOf(effect).some(value => value === call || sameHandle(handle, value));
  if (direct && target.getName() === 'subscribe') return [];
  const cleaned = cleanupCalls(effect).some(c => sameHandle(handle, c.getExpression())
    || callsMethod(c, handle, ['remove', 'unsubscribe', 'dispose']) || removesListener(call, c));
  return cleaned ? [] : [factAt('listener-leak', call, shorten(callee))];
}

export const memoryLeakFacts = (sf: SourceFile): Fact[] => checkCalls(sf, [timerLeaks(sf), animationLeaks, listenerLeaks]);
