import type { CommitSummary, Conflict, Preparation, ReleaseState } from '../../../src/domain/release';
import type { AnalysisIssue, FeatureHealth, ReportComparison, ScanResult, SourceVersion, Technology, Violation } from '../../../src/domain/types';
import type { FindingGroup, ProofId, ProofStatus, Verdict, VerdictState, Weight } from '../../../src/domain/verdict';

export type {
  AnalysisIssue, CommitSummary, Conflict, FeatureHealth, FindingGroup, Preparation, ProofId, ProofStatus, ReleaseState,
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
  titles: Titles;
  strengths: string[];
  /** Resume el código analizado: sirve para saber si una comprobación sigue valiendo. */
  fingerprint: string;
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
  /** Últimas líneas de lo que falló */
  output?: string;
}

/** Resultado de la revisión completa. */
export interface ReadyView {
  /** Código para el que vale; vacío si alguien lo cambió mientras se comprobaba. */
  fingerprint: string;
  finishedAt: string;
  checks: CheckView[];
  /** Lo que no cubre ni siquiera un «Listo» */
  limits: string[];
  source?: SourceVersion;
  /** Ausentes si ni siquiera se pudo analizar */
  state?: VerdictState;
  failed?: ProofId[];
  missing?: ProofId[];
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
  review: number;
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
  ready(root: string, lang: Lang): Promise<EngineResult<ReadyView | null>>;
  cancelReady(): Promise<void>;
  release(root: string, branches: BranchPair, lang: Lang): Promise<EngineResult<ReleaseResponse>>;
  /** Rama y commit abiertos ahora mismo; null si la carpeta no usa Git. */
  source(root: string): Promise<EngineResult<SourceVersion | null>>;
  doctor(root: string, lang: Lang): Promise<EngineResult<DoctorView>>;
  initPreview(root: string, preset: InitPreset): Promise<EngineResult<InitPreview>>;
  initWrite(root: string, preset: InitPreset, force: boolean): Promise<EngineResult<{ configPath: string }>>;
  updateBaseline(root: string): Promise<EngineResult<{ file: string; count: number }>>;
  compare(root: string, lang: Lang): Promise<EngineResult<ComparisonView | null>>;
  exportJson(root: string, lang: Lang): Promise<EngineResult<string | null>>;
  exportHtml(root: string, lang: Lang): Promise<EngineResult<string | null>>;
  openInEditor(root: string, file: string, line?: number): Promise<void>;
  revealInFinder(target: string): Promise<void>;
  readSnippet(root: string, file: string, line?: number): Promise<CodeSnippet | null>;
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
