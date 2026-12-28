import type { Diagnostic, DiagnosticMessage } from '../shared/i18n';
export interface LayerConfig {
  /** Nombre de la capa, p. ej. "presentation" */
  name: string;
  /** Patrones de ruta (substring o glob simple con *) que identifican la capa */
  patterns?: string[];
  /** Exact, case-sensitive paths relative to the scanned root, using / separators. */
  files?: string[];
  /**
   * Capas de las que ESTA capa puede depender.
   * Si es null/omitido, no hay restricción.
   */
  allowedDependencies?: string[];
  /**
   * Módulos externos (npm) prohibidos en esta capa.
   * Soporta prefijos: "@supabase" bloquea "@supabase/supabase-js".
   */
  forbiddenExternal?: string[];
}

/** Nivel de una regla: error (default, falla --ci), warning (no falla) u off */
export type RuleLevel = 'error' | 'warning' | 'off';

export interface FeatureRuleConfig {
  /** Patrones que identifican las carpetas de features (ej. ["src/features/*", "features/*"]) */
  patterns?: string[];
  /** Si true (default), exige importar a través del index.ts o API pública de la feature */
  enforcePublicApi?: boolean;
  /**
   * Impide usar otra feature de la misma carpeta, ni siquiera por su API pública.
   * Es la regla de slices de Feature-Sliced Design; su notación `@x` sigue permitida.
   */
  isolated?: boolean;
  /** Dependencias cruzadas permitidas entre features: { "cart": ["auth", "products"] } */
  allowedCrossImports?: Record<string, string[]>;
}

export type Platform = 'react-native' | 'web' | 'node';

/** Por dónde entran datos de fuera a una ruta. */
export type InputSource = 'body' | 'query' | 'params';

/** Promesa que deben cumplir las rutas HTTP: «toda ruta valida lo que recibe». */
export interface ContractConfig {
  /** Frase que se muestra cuando una ruta no cumple. */
  name: string;
  /** Rutas a las que obliga, con `*`. Si se omite, todas. */
  routes?: string[];
  except?: string[];
  /** Datos que deben pasar por un esquema antes de usarse. */
  validates?: InputSource[];
  /** Middleware por el que debe pasar la petición. */
  uses?: string[];
}

export interface AutopsiaConfig {
  layers: LayerConfig[];
  /** Módulos externos que se consideran "acceso directo a datos/red" */
  dataAccessModules: string[];
  /** Capas donde el acceso directo a datos es violación (típicamente presentation) */
  noDirectDataAccessIn: string[];
  /** Reglas de aislamiento entre features / módulos */
  features?: FeatureRuleConfig;
  /** Carpetas a ignorar */
  ignore?: string[];
  /** Lo que deben cumplir las rutas de Hono o Express. */
  contracts?: ContractConfig[];
  /** Carpeta del backend, si está en otro proyecto: sirve para comprobar a qué rutas llama la app. */
  backend?: string;
  /** Rama en la que se trabaja y rama que se publica, para `autopsia release`. */
  release?: { from?: string; to?: string };
  /** Severidad por regla. Si se omite, todas corren como "error". */
  rules?: Record<string, RuleLevel>;
  /** Fuerza la plataforma. Si se omite, se deduce del package.json más cercano a cada archivo. */
  platform?: Platform;
  /** Límites de component-size y clean-code. */
  limits?: QualityLimits;
  /**
   * Exige cobertura arquitectónica completa: todos los archivos deben pertenecer
   * a una sola capa y todos los imports internos deben poder resolverse.
   */
  strict?: boolean;
}

export interface QualityLimits {
  /** Default 250 */
  componentLines?: number;
  /** Default 150 */
  hookLines?: number;
  /** Líneas de código por función que no es componente ni hook. Default 60 */
  functionLines?: number;
  /** Líneas de código por archivo. Default 500 */
  fileLines?: number;
  /** Complejidad cognitiva máxima por función. Default 15 */
  cognitiveComplexity?: number;
  /** Bloques anidados permitidos. Default 4 */
  nestingDepth?: number;
  /** Parámetros permitidos por función. Default 4 */
  parameters?: number;
}

export type DependencyKind = 'import' | 'dynamic-import' | 'require' | 're-export';

/** Evidencia de una dependencia encontrada en el AST. */
export interface Dependency {
  suppressedRules?: string[];
  unanalyzable?: boolean;
  /** Texto escrito en el módulo, p. ej. "@/domain/User". */
  specifier: string;
  kind: DependencyKind;
  line: number;
  column: number;
  typeOnly: boolean;
  /** En un ciclo: el archivo lo usa nada más cargarse, no dentro de una función. */
  usedAtLoad?: boolean;
  /** De un paquete de datos solo trae enumeraciones, tipos o errores: no pide nada. */
  describesOnly?: boolean;
  external: boolean;
  /** Ruta relativa al proyecto para dependencias internas resueltas. */
  resolvedPath?: string;
  /** false significa que era un import interno, pero TypeScript no pudo resolverlo. */
  resolved: boolean;
}

/**
 * Reglas suprimidas por comentarios `autopsia-ignore-*`, por import.
 * La clave es la ruta resuelta (internos) o el especificador (externos);
 * el valor es la lista de reglas suprimidas, donde "*" significa todas.
 */
export interface FileSuppressions {
  internal: Record<string, string[]>;
  external: Record<string, string[]>;
}

export interface MiddlewareUse {
  /** Rutas que cubre, con `*` */
  path: string;
  names: string[];
}

/** Router creado en un archivo: `src/routes/users.ts#users`. */
export type RouterId = string;

export interface RouteEvidence {
  router: RouterId;
  method: string;
  path: string;
  line: number;
  /** Middleware registrado antes que la ruta, en el orden en que corre. */
  middleware: MiddlewareUse[];
  /** Datos de la petición que se usan sin pasar por un esquema. */
  unvalidated: InputSource[];
  suppressedRules?: string[];
  /** El parámetro solo acepta ciertos valores (`:id{[0-9]+}`), así que no tapa a las rutas siguientes. */
  isSelective?: boolean;
  /** Quien atiende la ruta comprueba dentro quién llama. */
  checksCaller?: boolean;
  /** Usa los datos de la sesión sin comprobarla: cuenta con que lo hizo un middleware. */
  readsUser?: boolean;
  /** Protecciones del mismo router que se registran después y, por eso, no la cubren. */
  missed?: string[];
  /** El código la declara pública a propósito: `@Public()`. */
  isPublic?: boolean;
  /** Entradas descritas con un DTO: solo se comprueban si la app tiene un ValidationPipe. */
  described?: InputSource[];
}

/** Lo que un archivo de NestJS aporta a toda la aplicación. */
export interface NestEvidence {
  controllers: { id: string; name: string; line: number; suppressedRules?: string[] }[];
  /** Controladores que registra algún módulo de este archivo. */
  registered: string[];
  /** DTOs que reciben sus rutas. */
  inputs: string[];
  isModule?: boolean;
  /** Registra controladores que no se pueden seguir en el código. */
  isOpen?: boolean;
  usesForwardRef?: boolean;
  /** Guards que se aplican a todas las rutas. */
  guards?: string[];
  /** Instala un ValidationPipe para toda la app. */
  validates?: boolean;
}

/** Un router que cuelga de otro: `app.route('/users', users)`. */
export interface MountEvidence {
  router: RouterId;
  target: RouterId;
  path: string;
  middleware: MiddlewareUse[];
}

/** Petición de la app a su API: `fetch(`${BASE}/orders/${id}`)`. */
export interface ApiCall {
  /** '*' cuando el método se decide al ejecutar */
  method: string;
  /** Sin query; cada valor interpolado queda como `:param` */
  path: string;
  line: number;
  /** `https://api.example.com`, si la dirección lo dice: puede ser este backend u otro servicio. */
  origin?: string;
  suppressedRules?: string[];
}

export interface RegisteredScreen {
  name: string;
  /** Componente que la dibuja y archivo del que se importa */
  component?: string;
  file?: string;
}

/** Pantallas que un archivo registra en React Navigation y a cuáles navega. */
export interface ScreenLinks {
  registered: RegisteredScreen[];
  /** Hay pantallas cuyo nombre solo se conoce al ejecutar: no se puede afirmar que falte alguna. */
  hasUnknown: boolean;
  visited: { name: string; line: number; suppressedRules?: string[] }[];
}

export interface FileNode {
  /** Ruta relativa al root escaneado */
  path: string;
  layer: string | null;
  /** Imports internos resueltos (rutas relativas al root) */
  internalImports: string[];
  /** Imports externos (paquetes npm / react-native) */
  externalImports: string[];
  /** Solo imports de tipos (import type ...) — se excluyen de reglas de dependencia */
  typeOnlyImports: string[];
  /** Dependencias completas con evidencia y estado de resolución. */
  dependencies?: Dependency[];
  /** Casos de prueba que contiene, si es un archivo de tests */
  testCount?: number;
  /** Solo presente si el archivo tiene comentarios autopsia-ignore */
  suppressions?: FileSuppressions;
  /** Solo presente si el AST tiene hallazgos de calidad de React Native */
  codeFacts?: CodeFact[];
  /** Rutas HTTP que publica el archivo */
  routes?: RouteEvidence[];
  mounts?: MountEvidence[];
  nest?: NestEvidence;
  apiCalls?: ApiCall[];
  screens?: ScreenLinks;
}

export type CodeFactKind =
  | 'unchecked-field'
  | 'server-code-in-client'
  | 'server-env-in-client'
  | 'dead-island'
  | 'eager-islands'
  | 'async-client-component'
  | 'open-action'
  | 'nested-list'
  | 'debuggable-release'
  | 'missing-privacy'
  | 'unchecked-nested'
  | 'scrollview-map'
  | 'flatlist-key'
  | 'flatlist-render'
  | 'component-size'
  | 'hook-size'
  | 'direct-fetch'
  | 'timer-leak'
  | 'listener-leak'
  | 'animation-leak'
  | 'inline-context-value'
  | 'high-freq-context'
  | 'heavy-render-compute'
  | 'animated-js-driver'
  | 'console-in-prod'
  | 'async-use-effect'
  | 'unsafe-json-parse'
  | 'silent-catch'
  | 'stuck-loading'
  | 'state-mutation'
  | 'insecure-token-storage'
  | 'cleartext-http'
  | 'hardcoded-secret'
  | 'async-effect-race'
  | 'missing-keyboard-avoiding'
  | 'console-in-web'
  | 'cleartext-http-web'
  | 'data-global'
  | 'host-global'
  | 'function-size'
  | 'file-size'
  | 'cognitive-complexity'
  | 'deep-nesting'
  | 'too-many-params'
  | 'explicit-any'
  | 'ts-suppression'
  | 'duplicate-function'
  | 'unused-export'
  | 'derived-state'
  | 'conditional-hook'
  | 'endless-effect'
  | 'missing-key'
  | 'index-key'
  | 'leaked-render'
  | 'floating-promise'
  | 'async-iterator'
  | 'async-promise-executor'
  | 'mutated-state'
  | 'assignment-condition'
  | 'unsafe-html'
  | 'dynamic-code'
  | 'web-token-storage'
  | 'public-secret-env'
  | 'open-post-message'
  | 'weak-random'
  | 'sql-injection'
  | 'command-injection'
  | 'open-cors'
  | 'guessable-secret'
  | 'unverified-jwt'
  | 'open-redirect'
  | 'request-forgery'
  | 'path-traversal'
  | 'test-no-assert'
  | 'test-tautology'
  | 'test-weak'
  | 'test-skipped'
  | 'test-only'
  | 'test-mocked-subject'
  | 'test-swallowed'
  | 'test-conditional'
  | 'test-asserts-mock'
  | 'unchecked-response'
  | 'leaked-password'
  | 'raw-text'
  | 'undeclared-package'
  | 'missing-permission'
  | 'missing-usage-text'
  | 'missing-env'
  | 'missing-expo-env'
  | 'promise-response'
  | 'empty-handler'
  | 'placeholder-handler'
  | 'coming-soon'
  | 'inert-control'
  | 'dev-url'
  | 'debug-signing'
  | 'looping-effect'
  | 'lost-query'
  | 'open-interval'
  | 'missing-handler'
  | 'undeclared-in-script'
  | 'promise-condition'
  | 'skipped-pause'
  | 'blank-callback'
  | 'text-sort'
  | 'past-the-end'
  | 'unwatched-return'
  | 'lost-response'
  | 'swallowed-redirect'
  | 'whole-table'
  | 'outside-transaction'
  | 'nested-component'
  | 'random-key'
  | 'stale-state'
  | 'state-in-render'
  | 'submit-reload'
  | 'sizeless-image'
  | 'unprovided-service'
  | 'dead-click'
  | 'frozen-input'
  | 'expired-session'
  | 'endless-session'
  | 'exposed-cookie'
  | 'weak-hash'
  | 'plain-password'
  | 'loose-tls'
  | 'leaked-stack'
  | 'logged-secret'
  | 'plain-store'
  | 'missing-dependency'
  | 'unthrown-error'
  | 'awaited-list'
  | 'result-condition'
  | 'repeated-key'
  | 'uncalled-handler'
  | 'ignored-handler';

export type CleanArchVerdict = 'verified' | 'partial' | 'unverified' | 'failing';

export type CleanCodeVerdict = 'clean' | 'improvable' | 'failing';

export type PhaseStatus = 'pass' | 'warn' | 'fail';

export type ReadinessPhaseId = 'foundation' | 'architecture' | 'flows' | 'production';

export interface ReadinessPhase {
  id: ReadinessPhaseId;
  status: PhaseStatus;
  /** Número de pendientes o avisos en esta fase */
  issuesCount: number;
}

export interface FeatureHealth {
  /** Nombre del flujo o feature (p. ej. "auth", "login", "home") */
  name: string;
  /** Total de archivos detectados en este flujo */
  files: number;
  /** Capas presentes en este flujo */
  layers: string[];
  /** Violaciones de arquitectura dentro del flujo */
  architectureViolations: number;
  /** Avisos de calidad/rendimiento UI (FlatList vs ScrollView, tamaño, RAM, etc.) */
  uiWarnings: number;
  /** Salud porcentual (0–100) de archivos limpios en el flujo */
  healthPercent: number;
  status: 'healthy' | 'warning' | 'critical';
}

export type RemediationPriority = 'critical' | 'high' | 'medium';

export type RemediationStepId =
  | 'runtime-safety'
  | 'memory-leak'
  | 'architecture'
  | 'render-bottleneck'
  | 'ui-lists-size'
  | 'clean-code';

export interface RemediationStep {
  id: RemediationStepId;
  priority: RemediationPriority;
  /** Número de hallazgos en este paso */
  count: number;
  /** Archivos afectados */
  filesCount: number;
  /** Flujos afectados (p. ej. ["auth", "bikes"]) */
  affectedFlows: string[];
  /** Reglas asociadas para filtrar directamente en la UI */
  rules: string[];
}

export interface ProjectReadiness {
  cleanArchVerdict: CleanArchVerdict;
  /** Opcional: los reportes anteriores a clean-code no lo incluyen. */
  cleanCodeVerdict?: CleanCodeVerdict;
  phases: ReadinessPhase[];
  features: FeatureHealth[];
  /** Mapa ruta de archivo -> nombre del flujo/feature al que pertenece */
  flowByFile?: Record<string, string>;
  /** Plan de acción priorizado cuando la app tiene problemas o riesgos para producción */
  remediationPlan?: RemediationStep[];
}

/** Patrón de código encontrado en el AST que alimenta las reglas de calidad. */
export interface CodeFact {
  kind: CodeFactKind;
  line: number;
  params: Record<string, string | number>;
  /** Solo cuando este caso concreto es más o menos seguro que los demás de su tipo. */
  confidence?: Confidence;
  /** Reglas suprimidas en esa línea por comentarios autopsia-ignore */
  suppressedRules?: string[];
}

export type AnalysisIssueKind =
  | 'tsconfig-error'
  | 'empty-project'
  | 'unanalyzable-import'
  | 'invalid-config'
  | 'ambiguous-layer'
  | 'unclassified-file'
  | 'unresolved-import'
  | 'config-smell';

export interface AnalysisIssue {
  diagnostic?: Diagnostic;
  kind: AnalysisIssueKind;
  message: string;
  file?: string;
  line?: number;
  detail?: string;
}

export interface AnalysisCoverage {
  unanalyzableDependencies?: number;
  classifiedFiles: number;
  unclassifiedFiles: number;
  totalDependencies: number;
  resolvedInternalDependencies: number;
  unresolvedInternalDependencies: number;
  configErrors: number;
  ambiguousFiles: number;
  /** true solo cuando no quedó ninguna parte arquitectónica sin comprobar. */
  complete: boolean;
  issues: AnalysisIssue[];
}

/** Archivos del proyecto que no son .ts/.tsx y qué se hace con ellos. */
export interface SourceInventory {
  /** Archivos JavaScript (y .mts/.cts) que se analizan junto a los .ts/.tsx */
  javascript: string[];
  /** JavaScript fuera de toda capa: no se evalúa y se avisa. */
  skippedJavascript: string[];
  /** Componentes .vue o .svelte: el motor no los interpreta. */
  unsupported: string[];
}

export type Severity = 'error' | 'warning';

/**
 * Cuánta certeza hay. `confirmed`: falla seguro e impide publicar. `probable`:
 * suele ser un fallo, alguien debe mirarlo. `suggestion`: funciona, pero puede mejorar.
 */
export type Confidence = 'confirmed' | 'probable' | 'suggestion';

export interface Violation {
  diagnostic?: Diagnostic;
  rule: string;
  severity: Severity;
  file: string;
  line?: number;
  message: string;
  detail?: string;
  /** true si un comentario autopsia-ignore la suprime (se cuenta, no se reporta) */
  suppressed?: boolean;
  /** Ausente en reportes anteriores a la 0.9. */
  confidence?: Confidence;
}

/** De qué versión exacta del código habla un reporte. */
export interface SourceVersion {
  /** Ausente si no hay una rama activa, como en algunos trabajos de CI */
  branch?: string;
  commit: string;
  /** Hay cambios que todavía no están en ningún commit */
  isDirty: boolean;
}

export type TechnologyGroup = 'framework' | 'data' | 'tool';
/** Tecnología reconocida: «NestJS 11», «React Native 0.81 (iOS, Android)». */
export interface Technology {
  name: string;
  group: TechnologyGroup;
  version?: string;
  platforms?: string[];
}

export interface ScanResult {
  comparison?: ReportComparison;
  /** Ausente si la carpeta no usa Git. */
  source?: SourceVersion;
  technologies?: Technology[];
  /** Lo que el proyecto hace bien, con evidencia */
  strengths?: DiagnosticMessage[];
  scannedAt: string;
  root: string;
  totalFiles: number;
  filesByLayer: Record<string, number>;
  /** Violaciones activas (nuevas respecto al baseline, si existe) */
  violations: Violation[];
  /** Violaciones ya registradas en autopsia-baseline.json — no fallan --ci */
  tolerated?: Violation[];
  /** Violaciones suprimidas con comentarios autopsia-ignore (solo conteo) */
  suppressedCount?: number;
  healthByLayer: Record<string, number>;
  graph: FileNode[];
  /** Cobertura y problemas que pueden impedir certificar el resultado. */
  analysis?: AnalysisCoverage;
  /** Configuración que puede dar un resultado limpio aunque la arquitectura no lo esté. */
  configWarnings?: AnalysisIssue[];
  /** Evaluación de Clean Architecture, madurez por fases y salud por flujo/feature. */
  readiness?: ProjectReadiness;
}

export interface ReportComparison {
  added: Violation[];
  resolved: Violation[];
  persistent: Violation[];
  coverage: { previous: number | null; current: number | null; delta: number | null };
}
