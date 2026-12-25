import { Node, SourceFile, SyntaxKind } from 'ts-morph';
import { Fact, isJsx, isLocalName } from './ast';

/** Clientes de datos que el navegador ofrece sin importar nada. */
const DATA_GLOBALS = new Set(['localStorage', 'sessionStorage', 'indexedDB', 'XMLHttpRequest', 'WebSocket', 'EventSource']);
/** Entorno de ejecución: el dominio debe poder correr sin él. */
const HOST_GLOBALS = new Set(['window', 'document', 'navigator', 'alert']);

/** Uso real de un global: ni propiedad (`x.document`), ni declaración, ni nombre local. */
function isGlobalUse(identifier: Node): boolean {
  const parent = identifier.getParent();
  if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === identifier) {
    return /^(window|globalThis|self)$/.test(parent.getExpression().getText());
  }
  if (Node.isPropertyAssignment(parent) && parent.getNameNode() === identifier) return false;
  if (Node.isJsxAttribute(parent) || Node.isTypeReference(parent) || Node.isPropertySignature(parent)) return false;
  return !isLocalName(identifier);
}

export function runtimeGlobalFacts(sf: SourceFile, isDomain: boolean): Fact[] {
  const facts: Fact[] = [];
  const seen = new Set<string>();
  const report = (kind: Fact['kind'], node: Node, name: string) => {
    const key = `${name}:${node.getStartLineNumber()}`;
    if (seen.has(key)) return;
    seen.add(key);
    facts.push({ kind, line: node.getStartLineNumber(), params: { p0: name } });
  };

  for (const identifier of sf.getDescendantsOfKind(SyntaxKind.Identifier)) {
    const name = identifier.getText();
    if (DATA_GLOBALS.has(name) && isGlobalUse(identifier)) report('data-global', identifier, name);
    else if (isDomain && HOST_GLOBALS.has(name) && isGlobalUse(identifier)) report('host-global', identifier, name);
  }
  if (!isDomain) return facts;

  for (const access of sf.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)) {
    if (/^(process|import\.meta)\.env$/.test(access.getText())) report('host-global', access, access.getText());
  }
  const jsx = sf.getFirstDescendant((node) => isJsx(node));
  if (jsx) report('host-global', jsx, 'JSX');
  return facts;
}
