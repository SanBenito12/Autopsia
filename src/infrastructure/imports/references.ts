import { CallExpression, ImportDeclaration, Node, SourceFile, SyntaxKind, ts } from 'ts-morph';
import { DependencyKind } from '../../domain/types';
import { nodesOf } from '../checks/ast';
import { exportIsTypeOnly, importIsTypeOnly } from './type-only';

/** Una mención a otro módulo, todavía sin decidir si es del proyecto o un paquete. */
export interface Reference {
  specifier: string;
  kind: DependencyKind;
  typeOnly: boolean;
  at: Node;
  /** Línea a la que se aplica un comentario autopsia-ignore */
  directiveLine: number;
  /** Archivo al que TypeScript resolvió el módulo */
  target?: SourceFile;
  /** Lo que se trae por su nombre. Ausente si puede llegar el módulo entero. */
  names?: string[];
  /** `import(variable)`: el módulo solo se conoce al ejecutar. */
  isComputed?: boolean;
}

const namesOf = (declaration: ImportDeclaration): string[] | undefined =>
  declaration.getDefaultImport() || declaration.getNamespaceImport() ? undefined : declaration.getNamedImports().map((item) => item.getName());

/** Vite: `./tarea.ts?worker` es el archivo `./tarea.ts`, cargado de otra manera. */
const withoutQuery = (specifier: string, sf: SourceFile): SourceFile | undefined =>
  specifier.includes('?') ? resolveCall(specifier.replace(/\?.*$/, ''), sf) : undefined;

const importReferences = (sf: SourceFile): Reference[] => sf.getImportDeclarations().map((declaration) => ({
  specifier: declaration.getModuleSpecifierValue(),
  kind: 'import',
  typeOnly: importIsTypeOnly(declaration),
  at: declaration.getModuleSpecifier(),
  directiveLine: declaration.getStartLineNumber(),
  target: declaration.getModuleSpecifierSourceFile() ?? withoutQuery(declaration.getModuleSpecifierValue(), sf),
  names: namesOf(declaration),
}));

/**
 * Los barrels no pueden "lavar" dependencias: sus reexports forman aristas
 * reales del grafo y participan en reglas de capas y ciclos.
 */
const exportReferences = (sf: SourceFile): Reference[] => sf.getExportDeclarations().flatMap((declaration): Reference[] => {
  const at = declaration.getModuleSpecifier();
  if (!at) return [];
  return [{
    specifier: at.getLiteralValue(),
    kind: 're-export',
    typeOnly: exportIsTypeOnly(declaration),
    at,
    directiveLine: declaration.getStartLineNumber(),
    target: declaration.getModuleSpecifierSourceFile(),
  }];
});

function callKind(call: CallExpression): DependencyKind | undefined {
  const callee = call.getExpression();
  if (callee.getKind() === SyntaxKind.ImportKeyword) return 'dynamic-import';
  return Node.isIdentifier(callee) && callee.getText() === 'require' ? 'require' : undefined;
}

/**
 * ts-morph no ofrece getModuleSpecifierSourceFile para llamadas: se usa el
 * resolvedor oficial de TypeScript con las mismas opciones del proyecto.
 */
function resolveCall(specifier: string, sf: SourceFile): SourceFile | undefined {
  const project = sf.getProject();
  const { resolvedModule } = ts.resolveModuleName(specifier, sf.getFilePath(), project.getCompilerOptions(), ts.sys);
  return resolvedModule && project.getSourceFile(resolvedModule.resolvedFileName);
}

const callReferences = (sf: SourceFile): Reference[] => nodesOf(sf, SyntaxKind.CallExpression).flatMap((call): Reference[] => {
  const kind = callKind(call);
  if (!kind) return [];
  const argument: Node | undefined = call.getArguments()[0];
  if (!Node.isStringLiteral(argument) && !Node.isNoSubstitutionTemplateLiteral(argument)) {
    const specifier = argument?.getText() ?? '<missing argument>';
    return [{ specifier, kind, typeOnly: false, at: call, directiveLine: call.getStartLineNumber(), isComputed: true }];
  }
  const specifier = argument.getLiteralValue();
  return [{ specifier, kind, typeOnly: false, at: argument, directiveLine: argument.getStartLineNumber(), target: resolveCall(specifier, sf) ?? withoutQuery(specifier, sf) }];
});

/** Imports, reexports, import() y require() de un archivo. */
export const referencesOf = (sf: SourceFile): Reference[] => [...importReferences(sf), ...exportReferences(sf), ...callReferences(sf)];
