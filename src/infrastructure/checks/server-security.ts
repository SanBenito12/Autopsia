import { CallExpression, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { calleeOf, definitionsOf, enclosingFunction, Fact, factAt, nodesOf, shorten } from './ast';

const SQL_START = /^[`'"]?\s*(select\s[\s\S]+\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|with\s+\S+\s+as\s)/i;
/** Resolver definiciones y tipos es caro: solo se hace en archivos donde aparece alguna consulta. */
const MENTIONS_SQL = /\b(select\s[\s\S]{1,2000}?\sfrom|insert\s+into|update\s+\S+\s+set|delete\s+from|with\s+\S+\s+as)\s/i;
/** `ids.map(() => '?')` reparte marcadores, no valores. */
const PLACEHOLDERS = /=>\s*[('"`]*[?$:]/;
/** Una tabla no se puede pasar como parámetro: su nombre siempre va en el texto. */
const TABLE_NAME = /(^|\.)_?(table|tableName|TABLE\w*)$/;
const REQUEST = /\breq(uest)?\.(query|queries|param|params|body|header|headers|json|url)\b/;
const SECRET_NAME = /(^|[._[\]'"])[A-Z0-9_]*(SECRET|PASSWORD|PRIVATE_KEY|TOKEN|API_?KEY)[A-Z0-9_]*['"\]]*$/;
const ENVIRONMENT = /\benv\b/i;
const JWT_MODULE = /jwt|jsonwebtoken|jose/i;

const importsFrom = (sf: SourceFile, module: RegExp): boolean =>
  module.test(sf.getFullText()) && (sf.getImportDeclarations().some((declaration) => module.test(declaration.getModuleSpecifierValue())) ||
  nodesOf(sf, SyntaxKind.CallExpression).some((call) => call.getExpression().getText() === 'require' && module.test(call.getArguments()[0]?.getText() ?? '')));

const isTextLiteral = (node: Node | undefined): boolean => Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node);

/** Un número, un booleano o un texto fijo no pueden traer una consulta escondida. */
function isHarmless(node: Node): boolean {
  if (PLACEHOLDERS.test(node.getText()) || TABLE_NAME.test(node.getText())) return true;
  const type = node.getType();
  const parts = type.isUnion() ? type.getUnionTypes() : [type];
  return parts.every((part) => part.isNumber() || part.isBoolean() || part.isLiteral() || part.isUndefined());
}

/** Trozos variables de un texto: los `${…}` de una plantilla o los sumandos de una concatenación. */
function variableParts(node: Node): Node[] {
  if (Node.isTemplateExpression(node)) return node.getTemplateSpans().map((span) => span.getExpression());
  if (!Node.isBinaryExpression(node) || node.getOperatorToken().getText() !== '+') return isTextLiteral(node) ? [] : [node];
  return [node.getLeft(), node.getRight()].flatMap(variableParts);
}

/** El texto se arma aquí mismo o en la constante que se pasa. */
function builtText(node: Node | undefined): Node | undefined {
  const definition = Node.isIdentifier(node) ? definitionsOf(node)[0] : undefined;
  const value = Node.isVariableDeclaration(definition) ? definition.getInitializer() : node;
  return Node.isTemplateExpression(value) || Node.isBinaryExpression(value) ? value : undefined;
}

const hasRiskyParts = (text: Node): boolean => variableParts(text).some((part) => !isHarmless(part));

/** Valor que empieza por un dato de la petición, directo o guardado antes en una constante. */
function comesFromRequest(node: Node | undefined): boolean {
  if (!node) return false;
  if (Node.isTemplateExpression(node)) return node.getHead().getLiteralText() === '' && comesFromRequest(node.getTemplateSpans()[0].getExpression());
  const definition = Node.isIdentifier(node) ? definitionsOf(node)[0] : undefined;
  if (Node.isVariableDeclaration(definition)) return REQUEST.test(definition.getInitializer()?.getText() ?? '');
  return REQUEST.test(node.getText());
}

/** En una ruta de archivo, el dato peligra esté donde esté: `join(base, req.params.file)`. */
const mentionsRequest = (node: Node | undefined): boolean =>
  !!node && (comesFromRequest(node) || [...node.getDescendantsOfKind(SyntaxKind.Identifier)].some(comesFromRequest));

/** El código compara, limpia o valida algo antes: hay que leerlo para saber si basta. */
const CHECKS_VALUE = /\b(includes|has|startsWith|test|match|basename|safeParse|parse|allow\w*|whitelist|valid\w*|sanitiz\w*|escape\w*)\b/i;

/** Un dato de la petición que llega tal cual, sin nada en la función que lo revise. */
const certaintyOf = (call: CallExpression, isDirect: boolean): 'confirmed' | 'probable' =>
  isDirect && !CHECKS_VALUE.test((enclosingFunction(call) ?? call).getText()) ? 'confirmed' : 'probable';

const requestReaches = (text: Node): boolean => variableParts(text).some((part) => !isHarmless(part) && comesFromRequest(part));

type Check = (call: CallExpression, callee: string) => Fact[];

const sqlInjection: Check = (call) => {
  const text = builtText(call.getArguments()[0]);
  return text && SQL_START.test(text.getText()) && hasRiskyParts(text) ? [factAt('sql-injection', call, shorten(text.getText()), certaintyOf(call, requestReaches(text)))] : [];
};

const commandInjection: Check = (call, callee) => {
  if (!/^((cp|child_process|childProcess)\.)?exec(Sync|Async)?$/.test(callee)) return [];
  const text = builtText(call.getArguments()[0]);
  return text && hasRiskyParts(text) ? [factAt('command-injection', call, shorten(call.getText()), certaintyOf(call, requestReaches(text)))] : [];
};

const TAINTED: { kind: Fact['kind']; callee: RegExp; isTainted: (node: Node | undefined) => boolean }[] = [
  { kind: 'open-redirect', callee: /^(c|ctx|res|response|reply)\.redirect$/, isTainted: comesFromRequest },
  { kind: 'request-forgery', callee: /^(globalThis\.)?fetch$|^(axios|got|ky)(\.\w+)?$/, isTainted: comesFromRequest },
  { kind: 'path-traversal', callee: /(^|\.)(readFile|readFileSync|createReadStream|sendFile|download|unlink|unlinkSync)$|^Bun\.file$/, isTainted: mentionsRequest },
];

const taintedArgument: Check = (call, callee) => TAINTED
  .filter(({ callee: pattern, isTainted }) => pattern.test(callee) && isTainted(call.getArguments()[0]))
  .map(({ kind }) => factAt(kind, call, shorten(call.getText()), certaintyOf(call, true)));

/** La respuesta de CORS deja entrar a cualquier web con la sesión de la persona. */
function isOpenPolicy(options: Node | undefined): boolean {
  if (!Node.isObjectLiteralExpression(options)) return false;
  const valueOf = (name: string) => {
    const property = options.getProperty(name);
    return Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
  };
  const origin = valueOf('origin');
  const isFunction = Node.isArrowFunction(origin) || Node.isFunctionExpression(origin);
  const [asked, answer] = isFunction ? origin.getParameters().map((parameter) => parameter.getName()) : [];
  const accepts = isFunction && (origin.getBody().getText() === asked || new RegExp(`^\\{?\\s*${answer}\\(null, true\\);?\\s*\\}?$`).test(origin.getBody().getText()));
  const isOpen = accepts || /^(true|['"`]\*['"`])$/.test(origin?.getText() ?? '');
  return isOpen && valueOf('credentials')?.getText() === 'true';
}

/** `cors({ origin: '*', credentials: true })`, `app.enableCors({ origin: true, … })` o devolver el mismo origen que llega. */
const openCors: Check = (call, callee) =>
  /^cors$|\.enableCors$/.test(callee) && isOpenPolicy(call.getArguments()[0]) ? [factAt('open-cors', call, `${callee}()`)] : [];

/** `@WebSocketGateway({ cors: { origin: true, credentials: true } })`, `NestFactory.create(App, { cors: … })` */
const openCorsOptions = (sf: SourceFile): Fact[] => nodesOf(sf, SyntaxKind.PropertyAssignment)
  .filter((property) => property.getName() === 'cors' && isOpenPolicy(property.getInitializer()))
  .map((property) => factAt('open-cors', property, 'cors'));

/** `sign(datos, 'clave')`, `jwt({ secret: 'clave' })` */
const literalJwtKey: Check = (call, callee) => {
  const [first, second] = call.getArguments();
  if (/(^|\.)(sign|verify)$/.test(callee) && isTextLiteral(second)) return [factAt('guessable-secret', call, `${callee}(…)`)];
  const secret = callee === 'jwt' && Node.isObjectLiteralExpression(first) ? first.getProperty('secret') : undefined;
  return Node.isPropertyAssignment(secret) && isTextLiteral(secret.getInitializer()) ? [factAt('guessable-secret', call, 'jwt({ secret })')] : [];
};

function unverifiedTokens(sf: SourceFile): Fact[] {
  const calls = nodesOf(sf, SyntaxKind.CallExpression).map((call) => ({ call, callee: calleeOf(call) }));
  if (calls.some(({ callee }) => /(^|\.)(verify|jwtVerify|verifyWithJwks)$/.test(callee))) return [];
  return calls.filter(({ callee }) => /^((jwt|jsonwebtoken|jose)\.)?(decode|decodeJwt|jwtDecode)$/.test(callee))
    .map(({ call, callee }) => factAt('unverified-jwt', call, `${callee}()`));
}

/** `process.env.JWT_SECRET ?? 'dev'` */
function fallbackSecrets(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.BinaryExpression).flatMap((node) => {
    const name = node.getLeft().getText();
    const isFallback = /^(\|\||\?\?)$/.test(node.getOperatorToken().getText()) && ENVIRONMENT.test(name) && SECRET_NAME.test(name);
    const value = node.getRight();
    const isSecret = isFallback && isTextLiteral(value) && value.getText().length > 2;
    return isSecret ? [factAt('guessable-secret', node, shorten(`${name} ${node.getOperatorToken().getText()} …`))] : [];
  });
}

/** Vulnerabilidades propias de un backend: el dato peligroso llega en la petición. */
export function serverSecurityFacts(sf: SourceFile): Fact[] {
  const usesJwt = importsFrom(sf, JWT_MODULE);
  const checks = [
    taintedArgument, openCors,
    ...(MENTIONS_SQL.test(sf.getFullText()) ? [sqlInjection] : []),
    ...(usesJwt ? [literalJwtKey] : []),
    ...(importsFrom(sf, /child_process/) ? [commandInjection] : []),
  ];
  const calls = nodesOf(sf, SyntaxKind.CallExpression).flatMap((call) => {
    const callee = calleeOf(call);
    return checks.flatMap((check) => check(call, callee));
  });
  return [...calls, ...openCorsOptions(sf), ...fallbackSecrets(sf), ...(usesJwt ? unverifiedTokens(sf) : [])];
}
