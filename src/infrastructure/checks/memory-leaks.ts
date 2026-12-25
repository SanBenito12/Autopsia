import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { bodyWithoutCleanup, checkCalls, Fact, factAt, isEffect, shorten } from './ast';

const SUBSCRIPTIONS = new Set(['addEventListener', 'addListener', 'subscribe', 'watchPositionAsync', 'onAuthStateChange']);
const UI_OR_HOOK_FILE = /\.(tsx|jsx)$|\/use[A-Z]\w*\.(ts|tsx|js|jsx)$/;

/** Temporizadores que el archivo nunca cancela. `new Promise((r) => setTimeout(r, 100))` es una espera, no una fuga. */
function timerLeaks(sf: SourceFile): (call: CallExpression, callee: string) => Fact[] {
  const text = sf.getFullText();
  const clearsInterval = /\bclearInterval\b/.test(text);
  const clearsTimeout = /\bclearTimeout\b/.test(text) || !UI_OR_HOOK_FILE.test(sf.getFilePath().replace(/\\/g, '/'));

  return (call, callee) => {
    const timer = callee.match(/^(?:window\.|globalThis\.)?(setInterval|setTimeout)$/)?.[1];
    if (timer === 'setInterval') return clearsInterval ? [] : [factAt('timer-leak', call, timer)];
    if (!timer || clearsTimeout) return [];
    const isSleep = call.getFirstAncestor((a) => Node.isNewExpression(a) && a.getExpression().getText() === 'Promise') !== undefined;
    return isSleep ? [] : [factAt('timer-leak', call, timer)];
  };
}

/** Animated.loop(...).start() en useEffect sin .stop() o .reset() al desmontar. */
function animationLeaks(call: CallExpression, callee: string): Fact[] {
  if (callee !== 'Animated.loop') return [];
  const effect = call.getFirstAncestor((a) => Node.isCallExpression(a) && isEffect(a.getExpression().getText()));
  const isLeaking = effect && !/\.(stop|reset)\s*\(/.test(effect.getText());
  return isLeaking ? [factAt('animation-leak', call, callee)] : [];
}

/** Listeners y suscripciones en un useEffect que no devuelve su limpieza. */
function listenerLeaks(call: CallExpression, callee: string): Fact[] {
  const body = isEffect(callee) ? bodyWithoutCleanup(call) : undefined;
  return (body?.getDescendantsOfKind(SyntaxKind.CallExpression) ?? []).flatMap((inner) => {
    const target = inner.getExpression();
    const isSubscription = Node.isPropertyAccessExpression(target) && SUBSCRIPTIONS.has(target.getName());
    return isSubscription ? [factAt('listener-leak', inner, shorten(target.getText()))] : [];
  });
}

/** Fugas de memoria y saturación de RAM. */
export const memoryLeakFacts = (sf: SourceFile): Fact[] => checkCalls(sf, [timerLeaks(sf), animationLeaks, listenerLeaks]);
