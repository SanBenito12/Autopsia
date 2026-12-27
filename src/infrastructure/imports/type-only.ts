import { ExportDeclaration, ImportDeclaration, Node, Symbol as TsSymbol, ts } from 'ts-morph';

const hasFlag = (symbol: TsSymbol, flag: ts.SymbolFlags): boolean => (symbol.getFlags() & flag) !== 0;

/** Sigue los alias de reexportación hasta la declaración real; undefined si forman un ciclo. */
function originalSymbol(node: Node): TsSymbol | undefined {
  const seen = new Set<TsSymbol>();
  let symbol = node.getSymbol();
  while (symbol && hasFlag(symbol, ts.SymbolFlags.Alias)) {
    if (seen.has(symbol)) return undefined;
    seen.add(symbol);
    symbol = symbol.getAliasedSymbol();
  }
  return symbol;
}

/** Only erase edges when TypeScript proves every binding has no value. */
function symbolIsTypeOnly(node: Node): boolean {
  const symbol = originalSymbol(node);
  return symbol !== undefined && symbol.getDeclarations().length > 0 &&
    !hasFlag(symbol, ts.SymbolFlags.Value) && hasFlag(symbol, ts.SymbolFlags.Type);
}

const allTypeOnly = (specifiers: { isTypeOnly(): boolean; getNameNode(): Node }[]): boolean =>
  specifiers.every((item) => item.isTypeOnly() || symbolIsTypeOnly(item.getNameNode()));

export function importIsTypeOnly(declaration: ImportDeclaration): boolean {
  if (declaration.isTypeOnly()) return true;
  // Namespace objects and side-effect imports remain runtime dependencies.
  if (declaration.getNamespaceImport()) return false;
  const named = declaration.getNamedImports();
  const defaultImport = declaration.getDefaultImport();
  if (named.length === 0 && !defaultImport) return false;
  return (!defaultImport || symbolIsTypeOnly(defaultImport)) && allTypeOnly(named);
}

export function exportIsTypeOnly(declaration: ExportDeclaration): boolean {
  const named = declaration.getNamedExports();
  return declaration.isTypeOnly() || (named.length > 0 && allTypeOnly(named));
}
