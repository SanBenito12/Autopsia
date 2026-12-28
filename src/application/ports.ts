import { CodeChange } from '../domain/test-strength';
import { BranchVersion, CommitSummary, ReleaseChange } from '../domain/release';
import { AnalysisIssue, AutopsiaConfig, FileNode, Platform, SourceInventory, SourceVersion, Technology } from '../domain/types';

/** Carpeta de un proyecto. Las rutas son relativas a ella ('' es la raíz); una absoluta se respeta. */
export interface ProjectFolder {
  readonly root: string;
  exists(target: string): boolean;
  isDirectory(target: string): boolean;
  isFile(target: string): boolean;
  /** Nombres ordenados de las subcarpetas; vacío si la carpeta no existe. */
  folders(target: string): string[];
  /** Nombres ordenados de los archivos; vacío si la carpeta no existe. */
  files(target: string): string[];
  readText(target: string): string;
  /** Crea las carpetas intermedias que falten. */
  writeText(target: string, text: string): void;
  remove(target: string): void;
}

export interface TsconfigReport {
  path: string;
  issues: AnalysisIssue[];
  malformed: boolean;
}

/** Motor que lee el código fuente del proyecto. */
export interface SourceAnalyzer {
  readonly typescriptVersion: string;
  analyze(root: string, config: AutopsiaConfig, tsconfig?: string): {
    graph: FileNode[]; outside: FileNode[]; inventory: SourceInventory; issues: AnalysisIssue[];
  };
  buildGraph(root: string, config: AutopsiaConfig, tsconfig?: string): FileNode[];
  /** Archivos de un backend con sus rutas HTTP, para compararlas con lo que pide la app. */
  readRoutes(root: string): FileNode[];
  loadTsconfig(root: string, tsconfig?: string): TsconfigReport;
  platformOf(root: string): Platform | undefined;
  /** Cambios que romperían el código, o solo los de los archivos indicados. */
  planChanges(root: string, config: AutopsiaConfig, only?: string[]): CodeChange[];
}

export interface Command {
  label: string;
  /** 'node' ejecuta con el mismo Node que corre Autopsia. */
  program: string;
  args: string[];
  /** Carpeta desde la que se ejecuta, relativa al proyecto */
  folder?: string;
}

export interface CommandResult {
  /** null si no llegó a terminar por sí mismo */
  code: number | null;
  timedOut: boolean;
  output: string;
}

export type CommandRunner = (command: Command, root: string, timeoutSeconds: number, signal?: AbortSignal) => Promise<CommandResult>;

/** Copia desechable del proyecto, con sus dependencias enlazadas. */
export interface Sandbox {
  root: string;
  close(): void;
}

/** Resultado de unir dos ramas sin hacerlo de verdad. */
export interface MergePreview {
  /** Identificador de los archivos resultantes */
  tree: string;
  conflicts: string[];
}

/** Un repositorio de Git que solo se lee. */
export interface Repository {
  /** Rama abierta; undefined si se abrió un commit suelto. */
  current?: string;
  /** Página del proyecto en GitHub */
  web?: string;
  /** Última vez que se descargaron las ramas de GitHub */
  fetchedAt?: Date;
  branches(): string[];
  /** Lo último que se conoce de una rama: lo publicado antes que la copia local. */
  branch(name: string): BranchVersion | undefined;
  /** Commit más nuevo de una rama: el de este equipo si ya incluye lo publicado, o el publicado. */
  latest(name: string): string | undefined;
  /** Punto del que salió la rama abierta. */
  commonAncestor(commit: string): string | undefined;
  /** Cambios de `from` que no están en `to`. */
  missing(from: string, to: string): CommitSummary[];
  /** Último cambio de un archivo en `from` que no está en `to`. */
  lastChange(file: string, from: string, to: string): CommitSummary | undefined;
  /** undefined si Git no puede calcularlo: una versión anterior a la 2.38 o ramas sin nada en común. */
  merge(into: string, from: string): MergePreview | undefined;
  isSame(one: string, other: string): boolean;
  changes(before: string, after: string): ReleaseChange[];
  /** Cuáles de esas palabras aparecen en una versión del proyecto. */
  mentions(version: string, words: string[]): Set<string>;
  /** Copia de una versión, con los archivos en conflicto tomados de `resolveWith`. Devuelve su carpeta. */
  snapshot(version: string, conflicts?: string[], resolveWith?: string): string;
  /** Borra todo lo temporal. */
  close(): void;
}

/** Todo lo que los casos de uso necesitan del exterior. */
export interface Ports {
  openFolder(root: string): ProjectFolder;
  analyzer: SourceAnalyzer;
  runCommand: CommandRunner;
  openSandbox(root: string): Sandbox;
  /** undefined si la carpeta no usa Git. */
  openRepository(root: string): Repository | undefined;
  /** Archivos cambiados según Git; undefined si no hay repositorio. */
  changedFiles(root: string): string[] | undefined;
  /** Frameworks y librerías que usa el proyecto. */
  technologiesOf(root: string): Technology[];
  /** Rama y commit actuales; undefined si no hay repositorio. */
  sourceVersion(root: string): SourceVersion | undefined;
}
