import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { calleeOf, checkCalls, enclosingFunction, Fact, factAt, functionName, nodesOf, shorten } from './ast';

const PRISMA_BULK = /^(this\.)?(\w*prisma\w*|tx|trx|db)\.\w+\.(deleteMany|updateMany)$/i;
const DRIZZLE_WRITE = /^(this\.)?(\w+\.)*(\w*db|database|drizzle|tx|trx)\.(update|delete)$/i;
/** Quien llama a su función `resetDatabase` o la guarda en `seed.ts` ya sabe que borra todo. */
const ON_PURPOSE = /seed|reset|clear|clean|purge|wipe|truncate|flush|fixture|vaciar|limpiar|everything|All$/i;
const SQL_WHOLE_TABLE = /^\s*(delete\s+from\s+[\w."`[\]]+|update\s+[\w."`[\]]+\s+set\s(?![^]*\bwhere\b)[^]+)\s*;?\s*$/i;

const isOnPurpose = (node: Node): boolean => {
  const fn = enclosingFunction(node);
  return ON_PURPOSE.test(node.getSourceFile().getBaseName()) || ON_PURPOSE.test((fn && functionName(fn)) ?? '');
};

/** `deleteMany()`, `deleteMany({})` o `{ where: {} }`: afecta a todas las filas. */
function hasNoFilter(call: CallExpression): boolean {
  const [options] = call.getArguments();
  if (!options) return true;
  if (!Node.isObjectLiteralExpression(options) || options.getProperties().some(Node.isSpreadAssignment)) return false;
  const where = options.getProperty('where');
  if (!where) return true;
  const value = Node.isPropertyAssignment(where) ? where.getInitializer() : undefined;
  return Node.isObjectLiteralExpression(value) && value.getProperties().length === 0;
}

/** Cadena completa a la que pertenece la llamada: `db.update(users).set({ … }).returning()`. */
function wholeChain(call: CallExpression): CallExpression {
  const access = call.getParent();
  const next = Node.isPropertyAccessExpression(access) ? access.getParent() : undefined;
  return Node.isCallExpression(next) && next.getExpression() === access ? wholeChain(next) : call;
}

/** Una consulta guardada en una variable puede recibir su filtro más adelante. */
const isFinished = (chain: Node): boolean => {
  const parent = chain.getParent();
  return Node.isAwaitExpression(parent) || Node.isReturnStatement(parent) || Node.isExpressionStatement(parent) || Node.isArrowFunction(parent) || Node.isArrayLiteralExpression(parent);
};

/** Borrar o cambiar una tabla entera por haber olvidado el filtro. */
function wholeTables(call: CallExpression, callee: string): Fact[] {
  const text = call.getSourceFile().getFullText();
  const isPrisma = PRISMA_BULK.test(callee) && /prisma/i.test(text) && hasNoFilter(call);
  const chain = wholeChain(call);
  const isDrizzle = DRIZZLE_WRITE.test(callee) && /drizzle/i.test(text) && call.getArguments().length === 1 && isFinished(chain) && !/\.where\s*\(/.test(chain.getText());
  return (isPrisma || isDrizzle) && !isOnPurpose(call) ? [factAt('whole-table', call, shorten(callee))] : [];
}

/** ``sql`delete from sessions` `` */
function wholeTablesInSql(sf: SourceFile): Fact[] {
  if (!/\b(delete\s+from|update\s+\S+\s+set)\s/i.test(sf.getFullText())) return [];
  const texts = [...nodesOf(sf, SyntaxKind.StringLiteral), ...nodesOf(sf, SyntaxKind.NoSubstitutionTemplateLiteral), ...nodesOf(sf, SyntaxKind.TemplateExpression)];
  return texts.filter((literal) => {
    const parent = literal.getParent();
    const isQuery = Node.isTaggedTemplateExpression(parent) || (Node.isCallExpression(parent) && /(^|\.)(query|execute|exec|run|raw|prepare|unsafe|\$executeRawUnsafe)$/.test(parent.getExpression().getText()));
    return isQuery && SQL_WHOLE_TABLE.test(literal.getText().slice(1, -1)) && !isOnPurpose(literal);
  }).map((literal) => factAt('whole-table', literal, shorten(literal.getText().slice(1, -1).trim())));
}

const WRITES = /^\.(\w+\.(create|createMany|update|updateMany|upsert|delete|deleteMany)|insert|update|delete|\$executeRaw\w*)$/;

/** Dentro de `prisma.$transaction((tx) => …)`, lo que se escribe con `prisma` no se deshace si algo falla. */
function outsideTransaction(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  const callback = call.getArguments()[0];
  if (!Node.isPropertyAccessExpression(callee) || !/^\$?transaction$/.test(callee.getName())) return [];
  if (!(Node.isArrowFunction(callback) || Node.isFunctionExpression(callback)) || callback.getParameters().length === 0) return [];
  const client = callee.getExpression().getText().replace(/\s*\n\s*/g, '');
  return callback.getDescendantsOfKind(SyntaxKind.CallExpression)
    .map((inner) => ({ inner, written: calleeOf(inner) }))
    .filter(({ written }) => written.startsWith(`${client}.`) && WRITES.test(written.slice(client.length)))
    .map(({ inner, written }) => factAt('outside-transaction', inner, shorten(written)));
}

/** Escrituras que alcanzan más de lo que se quería, o que no se pueden deshacer. */
export const dataSafetyFacts = (sf: SourceFile): Fact[] => [...checkCalls(sf, [wholeTables, outsideTransaction]), ...wholeTablesInSql(sf)];
