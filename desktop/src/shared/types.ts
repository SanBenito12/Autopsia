import type { Branch, BranchState } from '../../../src/domain/branches';
import type { CommitSummary, Conflict, Preparation, ReleaseState } from '../../../src/domain/release';
import type { AnalysisIssue, FeatureHealth, ReportComparison, ScanResult, SourceVersion, Technology, Violation } from '../../../src/domain/types';
import type { FindingGroup, ProofId, ProofStatus, Verdict, VerdictState, Weight } from '../../../src/domain/verdict';

export type {
  AnalysisIssue, Branch, BranchState, CommitSummary, Conflict, FeatureHealth, FindingGroup, Preparation, ProofId, ProofStatus, ReleaseState,
  ReportComparison, ScanResult, SourceVersion, Technology, VerdictState, Violation, Weight,
};
export type Lang = 'es' | 'en';
export type InitPreset = 'auto' | 'react-native' | 'expo' | 'web' | 'backend' | 'feature-sliced';

/** `clean` e `issues` son de versiones anteriores a la 0.9 y pueden seguir guardados. */
export type ProjectStatus = VerdictState | 'clean' | 'issues' | 'no-config' | 'error' | 'unknown';

export interface RecentProject {
  root: string;
  name: string;
  lastOpenedAt: string;
  status: ProjectStatus;
  /** Problemas que impiden publicar */
  newCount?: number;
  /** Corre sola la comprobación completa. Ausente mientras la persona no la haya pedido nunca: ejecuta los scripts del proyecto. */
  autoCheck?: boolean;
}

export interface VerdictView extends Pick<Verdict, 'state' | 'counts' | 'failed' | 'missing'> {
  /** Partes del código que no se pudieron leer */
  blindSpots: number;
}

/** Nombre corto de cada tipo de problema, por código. */
export type Titles = Record<string, string>;

/** Mensajes ya traducidos al idioma pedido; el renderer solo los muestra. */
export interface ScanOk {
  ok: true;
  result: ScanResult;
  /** Lo que se sabe sin ejecutar nada */
  verdict: VerdictView;
  /** El análisis, como una comprobación más */
  code: CheckView;
  /** Lo que el análisis deja fuera, como lo ya aceptado */
  limits: string[];
  titles: Titles;
  strengths: string[];
  /** Resume lo analizado, `código.aceptados`: sirve para saber si una comprobación sigue valiendo. */
  fingerprint: string;
  /** Commit que se revisó, si no es el código de la carpeta sino otra rama */
  version?: string;
  configPath: string;
  /** Capas supuestas, porque el proyecto no tiene configuración */
  proposal?: 'detected' | 'no-layers';
  /** Aristas source|target que violan reglas (para pintar el grafo). */
  edges: string[];
  coveragePercent: number;
  affectedByLayer: Record<string, number>;
  hasBaseline: boolean;
  durationMs: number;
}
export interface ScanFail {
  ok: false;
  error: { code: string; message: string; configPath?: string; issues?: AnalysisIssue[] };
}
export type ScanResponse = ScanOk | ScanFail;

export interface CheckView {
  id: ProofId;
  status: ProofStatus;
  detail: string;
  /** Los primeros errores de lo que falló */
  output?: string;
  /** Lo que hay que ejecutar en este equipo para poder comprobarlo */
  remedy?: { kind: RemedyKind; command: { label: string; program: string; args: string[] } };
  /** Puede correr ya, pero tarda tanto que lo decide la persona */
  isOnRequest?: boolean;
}
export type RemedyKind = 'install' | 'prisma';

export interface CheckOptions {
  /** Corre solo esta comprobación */
  only?: ProofId;
  /** Lo que ya se sabe de este mismo código: no se repite */
  known?: CheckView[];
  /** Nadie la pidió ahora mismo: no empieza lo que tarda minutos */
  isAutomatic?: boolean;
}

/** Resultado de la revisión completa. */
export interface ReadyView {
  /** Código para el que vale; vacío si alguien lo cambió mientras se comprobaba. */
  fingerprint: string;
  finishedAt: string;
  /** Todas, también las que no aplican */
  checks: CheckView[];
  /** Lo que no cubre ni siquiera un «Listo» */
  limits: string[];
  source?: SourceVersion;
  /** Cómo quedó al terminar; ausente si ni siquiera se pudo analizar */
  state?: VerdictState;
}

export type EngineEvent =
  | { kind: 'check-started'; root: string; id: ProofId }
  | { kind: 'check-done'; root: string; check: CheckView };

export interface BranchPair {
  from?: string;
  to?: string;
}

export interface ReleaseView {
  from: string;
  to: string;
  branches: string[];
  state: ReleaseState;
  headline: string;
  isEmpty: boolean;
  incoming: CommitSummary[];
  /** Cambios que producción tiene y tu rama no */
  missing: CommitSummary[];
  onlyMerges: boolean;
  conflicts: Conflict[];
  blocking: Violation[];
  /** Avisos nuevos que no impiden publicar */
  /** Posibles fallos nuevos que alguien tiene que mirar */
  review: number;
  later: number;
  resolved: number;
  preparation: Preparation;
  daysSinceFetch?: number;
  steps: { text: string; commands: string[]; link?: string }[];
}
export type ReleaseResponse = { ok: true; release: ReleaseView } | { ok: false; error: string; branches: string[] };

export interface ComparisonView extends ReportComparison {
  source?: SourceVersion;
  previousSource?: SourceVersion;
}

export interface DoctorIssueView {
  code: string;
  file?: string;
  line?: number;
  message: string;
  detail?: string;
  recommendation: string;
}
export interface DoctorView {
  status: 'ready' | 'incomplete' | 'error';
  configPath: string;
  tsconfigPath: string;
  typescriptVersion: string;
  totalFiles: number;
  classifiedFiles: number | null;
  detected: { name: string; folders: string[] }[];
  issues: DoctorIssueView[];
  warnings?: DoctorIssueView[];
}

export interface InitPreview {
  configExists: boolean;
  configPath: string;
  json: string;
  hasNoLayers: boolean;
  coverage: { totalFiles: number; classifiedFiles: number; percent: number; unclassifiedExamples: string[] };
}

export interface CodeSnippetLine {
  num: number;
  text: string;
  active: boolean;
}

export interface CodeSnippet {
  lines: CodeSnippetLine[];
}

export type EngineResult<T> = { ok: true; value: T } | { ok: false; message: string };

export interface AutopsiaApi {
  readonly platform: string;
  /** El menú de la ventana habla el mismo idioma que la interfaz. */
  useLanguage(lang: Lang): Promise<void>;
  pickFolder(lang: Lang): Promise<string | null>;
  scan(root: string, lang: Lang): Promise<EngineResult<ScanResponse>>;
  /** Ejecuta tipos, lint, tests y compilación del proyecto. null si se canceló. */
  ready(root: string, options: CheckOptions, lang: Lang): Promise<EngineResult<ReadyView | null>>;
  cancelReady(): Promise<void>;
  /** Último resultado guardado; null si nunca se comprobó. */
  savedCheck(root: string): Promise<ReadyView | null>;
  /** Prepara el equipo: instala las dependencias o genera el cliente de Prisma. Devuelve lo que salió mal, o null. */
  applyRemedy(root: string, kind: RemedyKind, lang: Lang): Promise<EngineResult<string | null>>;
  setAutoCheck(root: string, isOn: boolean): Promise<RecentProject[]>;
  /** Resumen del código que hay ahora mismo en la carpeta. */
  fingerprint(root: string): Promise<EngineResult<string>>;
  release(root: string, branches: BranchPair, lang: Lang): Promise<EngineResult<ReleaseResponse>>;
  /** Rama abierta y a cuáles se puede ir; null si la carpeta no usa Git. */
  branches(root: string): Promise<EngineResult<BranchState | null>>;
  switchBranch(root: string, name: string, lang: Lang): Promise<EngineResult<BranchState>>;
  /** Pregunta a GitHub qué hay de nuevo, sin cambiar nada tuyo. */
  fetchBranches(root: string, lang: Lang): Promise<EngineResult<BranchState>>;
  /** Trae a la rama abierta los commits publicados, si no hay nada que unir. */
  catchUp(root: string, lang: Lang): Promise<EngineResult<BranchState>>;
  /** Analiza otra rama sin cambiarse a ella. */
  scanBranch(root: string, name: string, lang: Lang): Promise<EngineResult<ScanResponse>>;
  doctor(root: string, lang: Lang): Promise<EngineResult<DoctorView>>;
  initPreview(root: string, preset: InitPreset): Promise<EngineResult<InitPreview>>;
  initWrite(root: string, preset: InitPreset, force: boolean): Promise<EngineResult<{ configPath: string }>>;
  /** Acepta un solo aviso ya revisado, o vuelve a contarlo */
  setAccepted(root: string, violation: Violation, isAccepted: boolean): Promise<EngineResult<void>>;
  updateBaseline(root: string): Promise<EngineResult<{ file: string; count: number }>>;
  compare(root: string, lang: Lang): Promise<EngineResult<ComparisonView | null>>;
  exportJson(root: string, lang: Lang): Promise<EngineResult<string | null>>;
  exportHtml(root: string, lang: Lang): Promise<EngineResult<string | null>>;
  openInEditor(root: string, file: string, line?: number): Promise<void>;
  revealInFinder(target: string): Promise<void>;
  /** Con `version`, el archivo como está en ese commit. */
  readSnippet(root: string, file: string, line?: number, version?: string): Promise<CodeSnippet | null>;
  takePendingOpen(): Promise<string | null>;
  recents(): Promise<RecentProject[]>;
  forgetRecent(root: string): Promise<RecentProject[]>;
  renameRecent(root: string, name: string): Promise<RecentProject[]>;
  rememberStatus(root: string, status: ProjectStatus, newCount?: number): Promise<RecentProject[]>;
  watch(root: string | null): Promise<void>;
  onWatchChange(listener: (file: string, root: string) => void): () => void;
  onEngineEvent(listener: (event: EngineEvent) => void): () => void;
  onMenu(listener: (command: MenuCommand) => void): () => void;
  onOpenPath(listener: (root: string) => void): () => void;
  pathForFile(file: File): string;
}

export type Tab = 'summary' | 'findings' | 'publish' | 'map' | 'settings';
export type MenuCommand = 'open' | 'rescan' | 'export' | `tab:${Tab}` | 'toggle-watch' | 'tour';
