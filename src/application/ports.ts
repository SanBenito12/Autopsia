import { CodeChange } from '../domain/test-strength';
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

export type CommandRunner = (command: Command, root: string, timeoutSeconds: number) => Promise<CommandResult>;

/** Copia desechable del proyecto, con sus dependencias enlazadas. */
export interface Sandbox {
  root: string;
  close(): void;
}

/** Todo lo que los casos de uso necesitan del exterior. */
export interface Ports {
  openFolder(root: string): ProjectFolder;
  analyzer: SourceAnalyzer;
  runCommand: CommandRunner;
  openSandbox(root: string): Sandbox;
  /** Archivos cambiados según Git; undefined si no hay repositorio. */
  changedFiles(root: string): string[] | undefined;
  /** Frameworks y librerías que usa el proyecto. */
  technologiesOf(root: string): Technology[];
  /** Rama y commit actuales; undefined si no hay repositorio. */
  sourceVersion(root: string): SourceVersion | undefined;
}
