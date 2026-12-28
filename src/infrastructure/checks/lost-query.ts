import { CallExpression, Node } from 'ts-morph';
import { calleeOf } from './ast';

/** Tipos con los que Prisma y Drizzle devuelven una consulta que todavía no se ha mandado. */
const LAZY_TYPE = /^(PrismaPromise|Prisma__\w+Client|QueryPromise)$/;
/** Con el cliente sin generar no hay tipos: se reconoce por cómo se escribe. */
const PRISMA_CALL = /^(this\.)?(\w*prisma\w*|tx|trx)\.\w+\.(create|createMany|update|updateMany|upsert|delete|deleteMany)$/i;
const DRIZZLE_CALL = /^(this\.)?(\w+\.)*(\w*db|database|drizzle|tx|trx)\.(insert|update|delete)$/i;

/** Primera llamada de la cadena: `db.insert(users)` en `db.insert(users).values(user).returning()`. */
function firstCall(call: CallExpression): CallExpression {
  const callee = call.getExpression();
  const previous = Node.isPropertyAccessExpression(callee) ? callee.getExpression() : undefined;
  return Node.isCallExpression(previous) ? firstCall(previous) : call;
}

/**
 * Prisma y Drizzle solo mandan la consulta cuando alguien la espera. Escrita
 * suelta no falla ni avisa: simplemente no ocurre.
 */
export function isLostQuery(call: CallExpression): boolean {
  const type = call.getType();
  if (LAZY_TYPE.test(type.getSymbol()?.getName() ?? '')) return true;
  const isUnknown = type.isAny() || type.isUnknown();
  const isLazy = isUnknown || (type.getProperty('then') !== undefined && type.getSymbol()?.getName() !== 'Promise');
  if (!isLazy) return false;
  if (PRISMA_CALL.test(calleeOf(call))) return /prisma/i.test(call.getSourceFile().getFullText());
  return DRIZZLE_CALL.test(calleeOf(firstCall(call))) && /drizzle/i.test(call.getSourceFile().getFullText());
}
