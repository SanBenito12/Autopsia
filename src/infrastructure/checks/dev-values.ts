import { Node, SourceFile, SyntaxKind } from 'ts-morph';
import { RuntimeContext } from '../platform';
import { enclosingFunction, Fact, factAt, nodesOf, shorten } from './ast';

const DEV_ADDRESS = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)([:/]|$)/i;
/** El código ya distingue desarrollo de producción. */
const DEV_GUARD = /__DEV__|NODE_ENV|\bisDev|\bDEV\b|hostname|debug|localhost/i;
/** Corre en el ordenador o en el servidor, no dentro de la app. */
const NOT_IN_APP = /(^|\/)(scripts|plugins|bin|server|tools|e2e|test|tests)\/|\.config\.|\+(api|html)\.|(^|\/)(env|test)\.[cm]?[jt]s$|\.(server|e2e|dev)\.|(^|\/)dev\w*\.[jt]sx?$/i;
/** Las sustituye el propio empaquetador, o solo se usan al desarrollar. */
const BUILT_IN_ENV = /^(NODE_ENV|JEST_\w+|EXPO_OS|EXPO_ROUTER_\w+)$|(^|_)DEV(_|$)/;

/** Lugares donde la dirección se usa de verdad; compararla o buscarla en otra URL no cuenta. */
function isUsed(literal: Node): boolean {
  const parent = literal.getParent();
  if (Node.isVariableDeclaration(parent) || Node.isPropertyAssignment(parent) || Node.isConditionalExpression(parent) || Node.isReturnStatement(parent)) return true;
  if (Node.isBinaryExpression(parent)) return /^(\?\?|\|\||\+|=)$/.test(parent.getOperatorToken().getText());
  return Node.isNewExpression(parent) || (Node.isCallExpression(parent) && !/\.(includes|startsWith|endsWith|indexOf|match|test|replace)$/.test(parent.getExpression().getText()));
}

function isGuarded(literal: Node): boolean {
  // `const LOCAL_SERVER = …`: el nombre ya dice para qué es.
  const names = literal.getAncestors().flatMap((ancestor) => Node.isVariableDeclaration(ancestor) || Node.isPropertyAssignment(ancestor) ? ancestor.getName() : []);
  if (names.some((name) => /dev|local|test/i.test(name))) return true;
  return literal.getAncestors().some((ancestor) => {
    if (Node.isConditionalExpression(ancestor)) return DEV_GUARD.test(ancestor.getCondition().getText());
    if (Node.isIfStatement(ancestor)) return DEV_GUARD.test(ancestor.getExpression().getText());
    return Node.isBinaryExpression(ancestor) && ancestor.getOperatorToken().getText() === '&&' && DEV_GUARD.test(ancestor.getLeft().getText());
  });
}

/** `process.env.API ?? 'http://localhost'` es un valor por defecto razonable donde la variable sí existe. */
function isFallback(literal: Node): boolean {
  const parent = literal.getParent();
  // `if (process.env.URL) return …; return 'http://localhost'`
  if (Node.isReturnStatement(parent)) return /\benv\b|\bwindow\b/i.test(enclosingFunction(literal)?.getText() ?? '');
  if (Node.isConditionalExpression(parent)) return /\benv\b/i.test(parent.getCondition().getText());
  return Node.isBinaryExpression(parent) && /^(\?\?|\|\|)$/.test(parent.getOperatorToken().getText()) && parent.getRight() === literal;
}

function devAddresses(sf: SourceFile, hasEnv: boolean): Fact[] {
  const literals = [
    ...nodesOf(sf, SyntaxKind.StringLiteral), ...nodesOf(sf, SyntaxKind.NoSubstitutionTemplateLiteral), ...nodesOf(sf, SyntaxKind.TemplateExpression),
  ];
  return literals.flatMap((literal) => {
    const text = Node.isTemplateExpression(literal) ? literal.getHead().getLiteralText() : literal.getLiteralValue();
    if (!DEV_ADDRESS.test(text) || !isUsed(literal) || isGuarded(literal) || (hasEnv && isFallback(literal))) return [];
    return [factAt('dev-url', literal, shorten(text))];
  });
}

/** `process.env.X` en una app móvil: Metro no lo sustituye y en el teléfono vale undefined. */
function missingEnv(sf: SourceFile, env: RuntimeContext['env']): Fact[] {
  if (env === undefined || env === 'inlined') return [];
  return nodesOf(sf, SyntaxKind.PropertyAccessExpression).flatMap((access) => {
    if (access.getExpression().getText() !== 'process.env') return [];
    const name = access.getName();
    return BUILT_IN_ENV.test(name) || (env === 'expo' && name.startsWith('EXPO_PUBLIC_')) ? [] : [factAt(env === 'expo' ? 'missing-expo-env' : 'missing-env', access, name)];
  });
}

/** Valores que funcionan en el ordenador de quien programa y fallan en el teléfono o el navegador de los demás. */
export function devValueFacts(sf: SourceFile, { platform, env, file = sf.getBaseName() }: RuntimeContext & { file?: string }): Fact[] {
  const isApp = platform === 'react-native' || platform === 'web';
  if (!isApp || NOT_IN_APP.test(file.replace(/\\/g, '/'))) return [];
  return [...devAddresses(sf, platform === 'web' || env !== 'none'), ...missingEnv(sf, env)];
}
