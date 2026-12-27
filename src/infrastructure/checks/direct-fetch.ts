import { Node, SourceFile } from 'ts-morph';
import { checkCalls, definitionsOf, Fact, factAt } from './ast';

/** Llamadas directas a fetch() global (o window/globalThis.fetch) sin pasar por un cliente/repositorio. */
export function directFetchFacts(sf: SourceFile): Fact[] {
  return checkCalls(sf, [(call, callee) => {
    const target = call.getExpression();
    const isOwn = callee === 'fetch' && definitionsOf(target).some((definition) => definition.getSourceFile() === sf);
    const isGlobal = Node.isIdentifier(target) ? callee === 'fetch' && !isOwn : /^(globalThis|window|self)\??\.fetch$/.test(callee);
    return isGlobal ? [factAt('direct-fetch', call, 'fetch()')] : [];
  }]);
}
