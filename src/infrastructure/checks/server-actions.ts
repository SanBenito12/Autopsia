import { SourceFile, SyntaxKind } from 'ts-morph';
import { GUARD_NAME } from '../../domain/rules/open-routes';
import { Fact, factAt, functionName, FunctionNode, functionsOf } from './ast';
import { functionsBehind } from './callees';
import { hasDirective, isServerFunction } from './directives';

/** Guarda, borra o cambia algo. */
const WRITES = /\.(insert|update|delete|create|createMany|upsert|updateMany|deleteMany|save|remove|destroy|\$executeRaw)\s*[(`]/;
/** Se usan sin sesión por definición. */
const PUBLIC_NAME = /sign|log_?(in|out)|register|registr|contact|subscri|newsletter|reset|forgot|verif|otp|waitlist|lead|locale|theme|cookie/i;
const MAX_DEPTH = 2;

/** ¿La función, o alguna del proyecto a la que llama, cumple la condición? */
function reaches(fn: FunctionNode, pattern: RegExp, depth = 0): boolean {
  if (pattern.test(fn.getText())) return true;
  if (depth >= MAX_DEPTH) return false;
  return fn.getDescendantsOfKind(SyntaxKind.CallExpression)
    .some((call) => functionsBehind(call.getExpression())?.some((next) => next !== fn && reaches(next, pattern, depth + 1)) ?? false);
}

/**
 * Una acción de servidor es una dirección pública: aunque solo la use un botón
 * escondido, cualquiera puede llamarla. Si cambia datos, tiene que mirar quién es.
 */
export function openActionFacts(sf: SourceFile): Fact[] {
  if (!/['"]use server['"]/.test(sf.getFullText())) return [];
  const isWhole = hasDirective(sf, 'use server');
  const exported = new Set(sf.getExportedDeclarations().keys());
  return functionsOf(sf).filter((fn) => isWhole ? exported.has(functionName(fn) ?? '') : isServerFunction(fn)).flatMap((fn) => {
    const name = functionName(fn) ?? 'default';
    if (PUBLIC_NAME.test(name) || !reaches(fn, WRITES) || reaches(fn, GUARD_NAME)) return [];
    return [factAt('open-action', fn, name)];
  });
}
