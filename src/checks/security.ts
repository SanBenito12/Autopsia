import { CallExpression, JsxAttribute, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { Fact, shorten } from './ast';

const SENSITIVE_KEY = /token|refresh|password|secret|jwt|credential/i;
const SANITIZED = /sanitiz|purify|escapeHtml/i;
const PUBLIC_ENV_SECRET = /^(NEXT_PUBLIC|EXPO_PUBLIC|REACT_APP|VITE|GATSBY|NUXT_PUBLIC)_\w*(SECRET|PRIVATE_KEY|PASSWORD|SERVICE_ROLE)/;
const RANDOM_SECRET = /token|secret|password|otp|nonce|session|csrf/i;

const isLiteralText = (node: Node | undefined): boolean => Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node);
type Report = (kind: Fact['kind'], node: Node, name: string) => void;

/** Valor que no puede traer marcado: un número, un booleano o algo importado (logos, constantes). */
function isInertValue(node: Node): boolean {
  const type = node.getType();
  if (type.isNumber() || type.isBoolean() || type.isNumberLiteral()) return true;
  return Node.isIdentifier(node) && (node.getSymbol()?.getDeclarations() ?? [])
    .some((d) => Node.isImportClause(d) || Node.isImportSpecifier(d));
}

function isTrustedHtml(node: Node | undefined): boolean {
  if (!node || isLiteralText(node) || SANITIZED.test(node.getText())) return true;
  return Node.isTemplateExpression(node) && node.getTemplateSpans().every((span) => isInertValue(span.getExpression()));
}

/** <style> propio y JSON-LD serializado no insertan marcado del usuario. */
function isInertTag(attribute: JsxAttribute): boolean {
  const owner = attribute.getParent().getParent();
  if (!Node.isJsxOpeningElement(owner) && !Node.isJsxSelfClosingElement(owner)) return false;
  const tag = owner.getTagNameNode().getText();
  return tag === 'style' || (tag === 'script' && /JSON\.stringify/.test(attribute.getText()));
}

/** HTML sin sanear insertado en el DOM: la vía clásica de XSS. */
function checkUnsafeHtml(sf: SourceFile, report: Report): void {
  for (const attribute of sf.getDescendantsOfKind(SyntaxKind.JsxAttribute)) {
    if (attribute.getNameNode().getText() !== 'dangerouslySetInnerHTML' || isInertTag(attribute)) continue;
    const html = attribute.getDescendantsOfKind(SyntaxKind.PropertyAssignment).find((p) => p.getName() === '__html');
    const isTrusted = html ? isTrustedHtml(html.getInitializer()) : SANITIZED.test(attribute.getText());
    if (!isTrusted) report('unsafe-html', attribute, 'dangerouslySetInnerHTML');
  }
  for (const assignment of sf.getDescendantsOfKind(SyntaxKind.BinaryExpression)) {
    const left = assignment.getLeft();
    if (assignment.getOperatorToken().getText() !== '=' || !Node.isPropertyAccessExpression(left)) continue;
    if (/^(inner|outer)HTML$/.test(left.getName()) && !isTrustedHtml(assignment.getRight())) report('unsafe-html', assignment, left.getName());
  }
}

/** Secretos en variables que el bundler publica dentro del cliente. */
function checkPublicSecrets(sf: SourceFile, report: Report): void {
  for (const access of sf.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)) {
    const isEnv = /^(process|import\.meta)\.env$/.test(access.getExpression().getText());
    if (isEnv && PUBLIC_ENV_SECRET.test(access.getName())) report('public-secret-env', access, access.getName());
  }
}

/** Nombre de la variable, propiedad o función donde acaba el valor. */
function destinationName(node: Node): string | undefined {
  const holder = node.getFirstAncestor((a) => Node.isVariableDeclaration(a) || Node.isPropertyAssignment(a) || Node.isFunctionDeclaration(a));
  return Node.isVariableDeclaration(holder) || Node.isPropertyAssignment(holder) || Node.isFunctionDeclaration(holder) ? holder.getName() : undefined;
}

interface CallCheck {
  kind: Fact['kind'];
  callee: RegExp;
  /** Devuelve lo que se mostrará en el mensaje, o undefined si la llamada es segura. */
  offender: (call: CallExpression) => string | undefined;
}

const CALL_CHECKS: CallCheck[] = [
  { kind: 'dynamic-code', callee: /^eval$/, offender: () => 'eval()' },
  { kind: 'dynamic-code', callee: /^(window\.)?set(Timeout|Interval)$/,
    offender: (call) => isLiteralText(call.getArguments()[0]) ? `${call.getExpression().getText()}()` : undefined },
  { kind: 'web-token-storage', callee: /^(window\.|globalThis\.)?(local|session)Storage\.setItem$/,
    offender: (call) => {
      const key = call.getArguments()[0]?.getText() ?? '';
      return SENSITIVE_KEY.test(key) ? shorten(key) : undefined;
    } },
  { kind: 'unsafe-html', callee: /^document\.write$/,
    offender: (call) => isTrustedHtml(call.getArguments()[0]) ? undefined : 'document.write' },
  { kind: 'unsafe-html', callee: /\.insertAdjacentHTML$/,
    offender: (call) => isTrustedHtml(call.getArguments()[1]) ? undefined : 'insertAdjacentHTML' },
  { kind: 'open-post-message', callee: /(^|\.)postMessage$/,
    offender: (call) => /^['"`]\*['"`]$/.test(call.getArguments()[1]?.getText() ?? '') ? 'postMessage' : undefined },
  { kind: 'weak-random', callee: /^Math\.random$/,
    offender: (call) => {
      const name = destinationName(call);
      return name && RANDOM_SECRET.test(name) ? name : undefined;
    } },
];

function checkCalls(sf: SourceFile, report: Report): void {
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = call.getExpression().getText();
    for (const check of CALL_CHECKS) {
      const offender = check.callee.test(callee) ? check.offender(call) : undefined;
      if (offender) report(check.kind, call, offender);
    }
  }
  for (const creation of sf.getDescendantsOfKind(SyntaxKind.NewExpression)) {
    if (creation.getExpression().getText() === 'Function') report('dynamic-code', creation, 'new Function()');
  }
}

export function securityFacts(sf: SourceFile): Fact[] {
  const facts: Fact[] = [];
  const report: Report = (kind, node, name) => facts.push({ kind, line: node.getStartLineNumber(), params: { p0: name } });
  checkUnsafeHtml(sf, report);
  checkPublicSecrets(sf, report);
  checkCalls(sf, report);
  return facts;
}
