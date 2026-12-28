import { CallExpression, Node, ObjectLiteralExpression, SourceFile, SyntaxKind } from 'ts-morph';
import { checkCalls, definitionsOf, enclosingFunction, Fact, factAt, functionName, nodesOf, shorten } from './ast';
import { unwrap } from './callees';

/** Valor escrito, directo o en una constante del proyecto. */
function written(node: Node | undefined): Node | undefined {
  const value = unwrap(node);
  const definition = value && definitionsOf(value)[0];
  return Node.isVariableDeclaration(definition) ? unwrap(definition.getInitializer()) : value;
}
const textOf = (node: Node | undefined): string | undefined => {
  const value = written(node);
  return Node.isStringLiteral(value) || Node.isNoSubstitutionTemplateLiteral(value) ? value.getLiteralValue() : undefined;
};
const propertyOf = (object: ObjectLiteralExpression, name: string): Node | undefined => {
  const property = object.getProperty(name);
  return Node.isPropertyAssignment(property) ? property.getInitializer() : undefined;
};
const imports = (sf: SourceFile, module: RegExp): boolean => sf.getImportDeclarations().some((declaration) => module.test(declaration.getModuleSpecifierValue()));
const nameAround = (node: Node): string => { const fn = enclosingFunction(node); return (fn && functionName(fn)) ?? ''; };

/** Solo corre al desarrollar: `if (__DEV__)`, `!isProduction && …`. */
const isForDevelopment = (node: Node): boolean => node.getAncestors().some((ancestor) => {
  const condition = Node.isIfStatement(ancestor) ? ancestor.getExpression() : Node.isConditionalExpression(ancestor) ? ancestor.getCondition() : Node.isBinaryExpression(ancestor) ? ancestor.getLeft() : undefined;
  return !!condition && condition !== node && /__DEV__|NODE_ENV|isDev|isProd|production|debug/i.test(condition.getText());
});

/** Para renovar una sesión hay que poder leer la que ya caducó. */
const READS_EXPIRED = /refresh|renew|logout|decode|expired|renovar/i;

/** `ignoreExpiration: true`, `rejectUnauthorized: false` */
function looseOptions(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.PropertyAssignment).flatMap((property): Fact[] => {
    const option = `${property.getName()}: ${property.getInitializer()?.getText()}`;
    if (option === 'ignoreExpiration: true' && !READS_EXPIRED.test(nameAround(property))) {
      const isStrategy = property.getAncestors().some((ancestor) => Node.isCallExpression(ancestor) && ancestor.getExpression().getText() === 'super');
      return [factAt('expired-session', property, option, isStrategy ? 'confirmed' : 'probable')];
    }
    if (option !== 'rejectUnauthorized: false' || isForDevelopment(property)) return [];
    const isDatabase = property.getAncestors().some((ancestor) => Node.isPropertyAssignment(ancestor) && ancestor.getName() === 'ssl');
    return [factAt('loose-tls', property, option, isDatabase ? 'suggestion' : 'probable')];
  });
}

/** Una sesión sin fecha de fin sirve para siempre a quien la robe. */
function endlessSessions(call: CallExpression, callee: string): Fact[] {
  const sf = call.getSourceFile();
  if (/\.sign$/.test(callee) && /\bnew SignJWT\b/.test(callee)) return /setExpirationTime/.test(callee) ? [] : [factAt('endless-session', call, 'SignJWT')];
  const [payload, , options] = call.getArguments();
  if (!/^(jwt\.|jsonwebtoken\.)?sign$/.test(callee) || !Node.isObjectLiteralExpression(payload) || !imports(sf, /^(jsonwebtoken|hono\/jwt)$/)) return [];
  const hasEnd = /\bexp\b/.test(payload.getText()) || payload.getProperties().some(Node.isSpreadAssignment);
  const allows = options && (!Node.isObjectLiteralExpression(options) || /expiresIn|\.\.\./.test(options.getText()));
  return hasEnd || allows ? [] : [factAt('endless-session', call, `${callee}()`)];
}

const SESSION_NAME = /session|sesion|token|jwt|auth|(^|[._-])sid$/i;
const READABLE_ON_PURPOSE = /csrf|xsrf|logged|has[_-]?session|is[_-]?auth/i;
const isSessionName = (name: string | undefined): boolean => !!name && SESSION_NAME.test(name) && !READABLE_ON_PURPOSE.test(name);

/** Nombre y opciones de la cookie que escribe la llamada. */
function cookieOf(call: CallExpression, callee: string): { name: Node; options?: Node } | undefined {
  const args = call.getArguments();
  if (/^set(Signed)?Cookie$/.test(callee) && args.length > 2) return { name: args[1], options: args[callee === 'setCookie' ? 3 : 4] };
  if (/^(res|response|reply)\.(cookie|setCookie)$/.test(callee)) return { name: args[0], options: args[2] };
  const isStore = /cookie/i.test(callee) && /\.set$/.test(callee) && args.length > 1;
  return isStore && !imports(call.getSourceFile(), /^(js-cookie|react-cookie|cookies-next)/) ? { name: args[0], options: args[2] } : undefined;
}

/** Una cookie de sesión sin `httpOnly` la puede leer cualquier script de la página. */
function exposedCookies(call: CallExpression, callee: string): Fact[] {
  const cookie = cookieOf(call, callee);
  const name = textOf(cookie?.name);
  if (!cookie || !isSessionName(name)) return [];
  const options = written(cookie.options);
  if (options && !Node.isObjectLiteralExpression(options)) return [];
  const isHidden = options && (propertyOf(options, 'httpOnly')?.getText() ?? (options.getProperties().some((property) => Node.isSpreadAssignment(property) || Node.isShorthandPropertyAssignment(property) && property.getName() === 'httpOnly') ? 'true' : 'false')) !== 'false';
  return isHidden ? [] : [factAt('exposed-cookie', call, name ?? '')];
}

/** Opciones de cookie en un objeto aparte: `{ httpOnly: false, secure, sameSite }` donde se guarda la sesión. */
function exposedCookieOptions(sf: SourceFile): Fact[] {
  return nodesOf(sf, SyntaxKind.PropertyAssignment).filter((property) => {
    const options = property.getParent();
    if (property.getName() !== 'httpOnly' || property.getInitializer()?.getText() !== 'false' || !Node.isObjectLiteralExpression(options)) return false;
    const isArgument = Node.isCallExpression(options.getParent());
    return !isArgument && ['secure', 'sameSite', 'maxAge'].some((name) => options.getProperty(name)) && /refresh_?token|access_?token|session/i.test((enclosingFunction(property)?.getParent() ?? sf).getText());
  }).map((property) => factAt('exposed-cookie', property, 'httpOnly: false'));
}

const PASSWORD = /passw|contrase[nñ]a/i;
const MIN_ROUNDS = 10;

/** Una contraseña con md5 o con pocas vueltas de bcrypt se adivina en minutos. */
function weakHashes(call: CallExpression, callee: string): Fact[] {
  const [first, second] = call.getArguments();
  const algorithm = /\bcreateHash\(\s*['"](\w+)['"]\s*\)\.update$/.exec(callee)?.[1];
  if (algorithm && PASSWORD.test(first?.getText() ?? '') && !/pwned/i.test(call.getSourceFile().getFullText())) return [factAt('weak-hash', call, algorithm, 'confirmed')];
  const [, method] = /^bcrypt(?:js)?\.(hash|hashSync|genSalt|genSaltSync)$/.exec(callee) ?? [];
  if (!method || (method.startsWith('hash') && !PASSWORD.test(first?.getText() ?? ''))) return [];
  const rounds = Number(written(method.startsWith('hash') ? second : first)?.getText());
  return rounds > 0 && rounds < MIN_ROUNDS ? [factAt('weak-hash', call, `bcrypt (${rounds})`)] : [];
}

/** El valor es la contraseña tal como llegó, sin pasar por ninguna función. */
function isAsReceived(value: Node | undefined, around: string): boolean {
  if (!Node.isIdentifier(value) && !Node.isPropertyAccessExpression(value)) return false;
  const text = value.getText();
  if (!/(^|\.)(password|contrase[nñ]a)$/i.test(text) || new RegExp(`(^|[^.\\w])${text.replace(/[.$]/g, '\\$&')}\\s*=[^=]`).test(around)) return false;
  const definition = definitionsOf(value)[0];
  return !Node.isVariableDeclaration(definition) || Node.isPropertyAccessExpression(unwrap(definition.getInitializer()));
}

const SAVES = /\.(create|createMany|update|updateMany|upsert|values|set)$/;

/** `prisma.user.create({ data: { password: input.password } })` */
function plainPasswords(call: CallExpression, callee: string): Fact[] {
  const around = enclosingFunction(call)?.getText() ?? '';
  const isOrm = /prisma|\.(insert|update)\(|\btx\b/i.test(callee) && SAVES.test(callee);
  if (!isOrm) return [];
  const fields = call.getArguments().flatMap((argument) => argument.getDescendantsOfKind(SyntaxKind.ObjectLiteralExpression).concat(Node.isObjectLiteralExpression(argument) ? [argument] : []));
  return fields.flatMap((object) => {
    const property = object.getProperty('password');
    const value = Node.isShorthandPropertyAssignment(property) ? property.getNameNode() : Node.isPropertyAssignment(property) ? unwrap(property.getInitializer()) : undefined;
    return property && isAsReceived(value, around) ? [factAt('plain-password', property, shorten(callee))] : [];
  });
}

const ANSWERS = /^(c|ctx|res|response|reply|NextResponse|Response)\.(json|send|status\(.*\)\.(json|send))$/s;

/** `res.json({ stack: error.stack })` enseña rutas y librerías del servidor. */
function leakedStacks(call: CallExpression, callee: string): Fact[] {
  if (!ANSWERS.test(callee)) return [];
  const stack = call.getArguments().flatMap((argument) => argument.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)).find((access) => access.getName() === 'stack' && !isForDevelopment(access));
  return stack ? [factAt('leaked-stack', stack, stack.getText())] : [];
}

const LOGS = /^(console|(this\.)?_?\w*log(ger)?)\.(log|info|debug|warn|error|verbose|trace)$/i;
const SECRET_VALUE = /^(password|passwd|contrase[nñ]a|(access|refresh|id|auth|user|session|bearer)_?token|token|jwt|client_?secret|secret|private_?key|api_?key|otp|cvv|cvc|card_?number)$/i;
/** El identificador para mandar avisos a un teléfono no abre ninguna sesión. */
const NOT_A_SESSION = /fcm|push|messaging|device|notific|expo|csrf/i;

const isSecretValue = (node: Node | undefined): node is Node => {
  const value = unwrap(node);
  const name = Node.isPropertyAccessExpression(value) ? value.getName() : Node.isIdentifier(value) ? value.getText() : '';
  if (!SECRET_VALUE.test(name) || NOT_A_SESSION.test(value?.getText() ?? '')) return false;
  return !/^(token|secret)$/i.test(name) || !NOT_A_SESSION.test(`${value?.getSourceFile().getBaseName()} ${enclosingFunction(value ?? node!)?.getText() ?? ''}`);
};

/** Valores que escribe el registro: sueltos, dentro de un texto o en un objeto. */
function loggedValues(argument: Node): (Node | undefined)[] {
  if (Node.isTemplateExpression(argument)) return argument.getTemplateSpans().map((span) => span.getExpression());
  if (Node.isBinaryExpression(argument) && argument.getOperatorToken().getText() === '+') return [argument.getLeft(), argument.getRight()].flatMap(loggedValues);
  if (!Node.isObjectLiteralExpression(argument)) return [argument];
  return argument.getProperties().map((property) => Node.isShorthandPropertyAssignment(property) ? property.getNameNode() : Node.isPropertyAssignment(property) ? property.getInitializer() : undefined);
}

/** `console.log('login', email, password)` */
function loggedSecrets(call: CallExpression, callee: string): Fact[] {
  if (!LOGS.test(callee) || isForDevelopment(call)) return [];
  const secret = call.getArguments().flatMap(loggedValues).find(isSecretValue);
  return secret ? [factAt('logged-secret', call, secret.getText())] : [];
}

const SESSION_KEY = /token|refresh|password|secret|jwt|credential/i;
const PLAIN_STORE = /AsyncStorage|\bMMKV\b|createMMKV/;
const SAFE_STORE = /encryptionKey|[Kk]eychain|SecureStore|EncryptedStorage/;

/** `storage.set('access_token', token)` donde `storage` es MMKV sin clave, o un envoltorio propio de AsyncStorage. */
function plainStores(call: CallExpression): Fact[] {
  const callee = call.getExpression();
  const [key, value] = call.getArguments();
  if (!Node.isPropertyAccessExpression(callee) || !/^(set|setItem|setString)$/.test(callee.getName()) || !value || callee.getText() === 'AsyncStorage.setItem') return [];
  const label = `${key.getText()} ${textOf(key) ?? ''}`;
  if (!SESSION_KEY.test(label) || NOT_A_SESSION.test(label)) return [];
  const store = definitionsOf(callee.getExpression())[0];
  if (!Node.isVariableDeclaration(store)) return [];
  const made = store.getInitializer()?.getText() ?? '';
  const source = /^(new MMKV|createMMKV)\b/.test(made) ? made : store.getSourceFile().getFullText();
  const isProjects = !store.getSourceFile().isInNodeModules() && !store.getSourceFile().isDeclarationFile();
  return isProjects && PLAIN_STORE.test(source) && !SAFE_STORE.test(source) ? [factAt('plain-store', call, shorten(key.getText()))] : [];
}

/** Sesiones, contraseñas y datos privados que quedan al alcance de otros. */
export const sessionSafetyFacts = (sf: SourceFile): Fact[] => [
  ...looseOptions(sf),
  ...exposedCookieOptions(sf),
  ...checkCalls(sf, [endlessSessions, exposedCookies, weakHashes, plainPasswords, leakedStacks, loggedSecrets, plainStores]),
];
