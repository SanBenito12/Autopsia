import { CallExpression, Node, SourceFile, SyntaxKind, Type } from 'ts-morph';
import { checkCalls, enclosingFunction, Fact, factAt, isPromise, nodesOf, shorten } from './ast';

/** `c.json(…)`, `res.status(200).json(…)`, `Response.json(…)` */
const SENDS = /^(c|ctx|context|res|response|reply|Response|NextResponse)\b.*\.(json|send)$/s;
const PASSWORD = /^(password|passwd|pwd|contrase(ñ|n)a|password_?hash|hashed_?password|password_?digest)$/i;
/** Los errores de un formulario se llaman como el campo que falla. */
const ERRORS = /error|issue|field|message|valid/i;

const fieldsOf = (type: Type): Type => type.getArrayElementType() ?? type.getNonNullableType();

/** Nombre del campo secreto que lleva el dato, en él o en un objeto que contiene. */
function secretIn(type: Type, at: Node, depth = 0): string | undefined {
  const target = fieldsOf(type);
  if (target.isAny() || !target.isObject() || target.getCallSignatures().length > 0) return undefined;
  for (const property of target.getProperties()) {
    const name = property.getName();
    const value = property.getTypeAtLocation(at);
    if (PASSWORD.test(name)) return value.isString() || value.isStringLiteral() || value.getUnionTypes().some((part) => part.isString()) ? name : undefined;
    const inner = depth === 0 && !ERRORS.test(name) ? secretIn(value, at, depth + 1) : undefined;
    if (inner) return `${name}.${inner}`;
  }
  return undefined;
}

/** Valores que se envían tal cual: el argumento o, si es un objeto escrito ahí, cada una de sus partes. */
function sentValues(argument: Node): Node[] {
  if (!Node.isObjectLiteralExpression(argument)) return [argument];
  return argument.getProperties().flatMap((property) => Node.isPropertyAssignment(property) ? property.getInitializer() ?? [] :
    Node.isShorthandPropertyAssignment(property) ? [property.getNameNode()] : []);
}

function sentFacts(call: CallExpression, callee: string): Fact[] {
  const argument = SENDS.test(callee) ? call.getArguments()[0] : undefined;
  if (!argument) return [];
  const pending = sentValues(argument).filter(isPromise).map((value) => factAt('promise-response', value, shorten(value.getText())));
  if (pending.length > 0) return pending;
  const secret = secretIn(argument.getType(), argument);
  return secret ? [factAt('leaked-password', call, secret)] : [];
}

/** En Nest, la respuesta es lo que devuelve el método: `return { data: this.service.create() }`. */
function returnedFacts(sf: SourceFile): Fact[] {
  if (!/@Controller\s*\(/.test(sf.getFullText())) return [];
  return nodesOf(sf, SyntaxKind.ReturnStatement).flatMap((statement) => {
    const method = enclosingFunction(statement);
    const value = statement.getExpression();
    const isRoute = Node.isMethodDeclaration(method) && Node.isClassDeclaration(method.getParent()) && method.getParentIfKind(SyntaxKind.ClassDeclaration)?.getDecorator('Controller') !== undefined;
    if (!isRoute || !Node.isObjectLiteralExpression(value)) return [];
    return sentValues(value).filter(isPromise).map((part) => factAt('promise-response', part, shorten(part.getText())));
  });
}

/** Lo que una ruta responde: promesas sin esperar (llegan como `{}`) y contraseñas. */
export function responseDataFacts(sf: SourceFile): Fact[] {
  return [...(/\.(json|send)\(/.test(sf.getFullText()) ? checkCalls(sf, [sentFacts]) : []), ...returnedFacts(sf)];
}
