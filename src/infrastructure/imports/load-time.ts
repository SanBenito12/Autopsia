import { ClassDeclaration, ImportDeclaration, Node, SourceFile, SyntaxKind } from 'ts-morph';
import { filesInCycles } from '../../domain/rules/circular-deps';
import { FileNode } from '../../domain/types';
import { isFunctionNode } from '../checks/ast';

const localNames = (declaration: ImportDeclaration): Set<string> => new Set([
  declaration.getDefaultImport()?.getText(), declaration.getNamespaceImport()?.getText(),
  ...declaration.getNamedImports().map((named) => named.getAliasNode()?.getText() ?? named.getName()),
].filter((name) => name !== undefined));

/** Dentro de una función o de una propiedad de instancia: se usa más tarde, no al cargar el archivo. */
const runsLater = (node: Node, sf: SourceFile): boolean => node.getAncestors().some((ancestor) => ancestor !== sf &&
  (isFunctionNode(ancestor) || (Node.isPropertyDeclaration(ancestor) && !ancestor.isStatic())));

const isType = (node: Node): boolean => node.getAncestors().some((ancestor) => Node.isTypeNode(ancestor) && !Node.isExpressionWithTypeArguments(ancestor)) ||
  node.getFirstAncestorByKind(SyntaxKind.InterfaceDeclaration) !== undefined;

/** Nest lee los tipos del constructor al definir la clase; con forwardRef espera a tenerlos. */
const injectedTypes = (declaration: ClassDeclaration): string[] => declaration.getDecorators().length === 0 ? [] :
  declaration.getConstructors().flatMap((builder) => builder.getParameters())
    .filter((parameter) => !parameter.getText().includes('forwardRef')).flatMap((parameter) => parameter.getTypeNode()?.getText() ?? []);

function needsAtLoad(sf: SourceFile, specifier: string): boolean {
  const names = new Set(sf.getImportDeclarations().filter((declaration) => declaration.getModuleSpecifierValue() === specifier).flatMap((declaration) => [...localNames(declaration)]));
  if (names.size === 0) return false;
  if (sf.getClasses().flatMap(injectedTypes).some((type) => names.has(type))) return true;
  return sf.getDescendantsOfKind(SyntaxKind.Identifier).some((identifier) => names.has(identifier.getText()) &&
    !identifier.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) && !identifier.getFirstAncestorByKind(SyntaxKind.ExportDeclaration) &&
    !isType(identifier) && !runsLater(identifier, sf));
}

/**
 * Marca los imports de un ciclo que el archivo usa nada más cargarse. Si los dos
 * lados se necesitan al cargar, uno de ellos se encuentra al otro vacío.
 */
export function markLoadTimeUses(sources: { path: string; source: SourceFile; node: FileNode }[]): void {
  const inCycles = filesInCycles(sources.map(({ node }) => node));
  for (const { path: file, source, node } of sources) {
    if (!inCycles.has(file)) continue;
    node.dependencies = node.dependencies?.map((dependency) => {
      const isInside = dependency.resolvedPath !== undefined && inCycles.has(dependency.resolvedPath) && !dependency.typeOnly;
      return isInside && needsAtLoad(source, dependency.specifier) ? { ...dependency, usedAtLoad: true } : dependency;
    });
  }
}
