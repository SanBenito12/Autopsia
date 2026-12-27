import * as path from 'path';
import { applyBaseline, Baseline, createBaseline } from '../domain/baseline';
import { validateConfig } from '../domain/config-validation';
import { computeAnalysisCoverage } from '../domain/coverage';
import { computeHealth } from '../domain/health';
import { computeReadiness } from '../domain/readiness';
import { LAYER_RULES } from '../domain/readiness/rule-groups';
import { runRules } from '../domain/rules/run';
import { strengthsOf } from '../domain/strengths';
import { detectConfigSmells, detectSourceGaps } from '../domain/smells';
import { AnalysisIssue, AutopsiaConfig, FileNode, ScanResult, Violation } from '../domain/types';
import { t } from '../shared/i18n';
import { initProject } from './init';
import { Ports, ProjectFolder } from './ports';
import { loadBaseline, resolveConfigPath } from './project-files';

/**
 * Núcleo del escaneo sin salida por consola. Lo usan la CLI y la app de
 * escritorio.
 */
export interface ScanProjectOptions {
  /** Ruta del config (relativa al root o absoluta). Default: autopsia.config.json */
  config?: string;
  tsconfig?: string;
  /** false ignora autopsia-baseline.json */
  baseline?: boolean;
  /** Sin configuración, usa la que propondría init, sin guardarla. */
  detect?: boolean;
  /** Carpeta original, si se analiza una copia: desde ella se busca el backend. */
  project?: string;
  /** Problemas que ya existían en otra versión: se cuentan aparte, como los del baseline. */
  known?: Violation[];
  /** Se llama justo antes de construir el grafo (tras validar la entrada). */
  onScanStart?: (root: string) => void;
}

export type ScanErrorCode = 'missing-path' | 'missing-config' | 'read-error' | 'invalid-config' | 'missing-tsconfig';

export interface ScanError {
  code: ScanErrorCode;
  message: string;
  configPath?: string;
  issues?: AnalysisIssue[];
}

export interface ScanSuccess {
  ok: true;
  result: ScanResult;
  config: AutopsiaConfig;
  configPath: string;
  /** Capas supuestas porque no hay configuración: detectadas en las carpetas, o ninguna. */
  proposal?: Proposal;
  /** Todas las violaciones no suprimidas, incluidas las toleradas por el baseline. */
  allViolations: Violation[];
  /** Archivos de test, con lo que importa cada uno */
  tests: FileNode[];
  /** Rutas del backend, si vive en otra carpeta */
  backend: FileNode[];
}

type Proposal = 'detected' | 'no-layers';

interface ScanFailure {
  ok: false;
  error: ScanError;
}

export type ScanOutcome = ScanSuccess | ScanFailure;

interface LoadedConfig {
  ok: true;
  config: AutopsiaConfig;
  configPath: string;
  proposal?: Proposal;
}

const fail = (code: ScanErrorCode, message: string, extra: Partial<ScanError> = {}): ScanFailure =>
  ({ ok: false, error: { code, message, ...extra } });

function proposeConfig(ports: Ports, root: string): LoadedConfig | ScanFailure {
  const { config, configPath, hasNoLayers } = initProject(ports, root, false, { dryRun: true });
  if (!config) return fail('missing-config', t('cli.missingConfig', { p0: root }), { configPath });
  return { ok: true, config, configPath, proposal: hasNoLayers ? 'no-layers' : 'detected' };
}

/** Comprueba todo lo que el usuario puede corregir antes de empezar a analizar. */
function loadConfig(ports: Ports, folder: ProjectFolder, opts: ScanProjectOptions): LoadedConfig | ScanFailure {
  if (!folder.exists('')) return fail('missing-path', t('cli.missingPath', { p0: folder.root }));
  const configPath = resolveConfigPath(folder, opts.config);
  if (!folder.exists(configPath) && opts.detect) return proposeConfig(ports, folder.root);
  if (!folder.exists(configPath)) return fail('missing-config', t('cli.missingConfig', { p0: folder.root }), { configPath });

  let config: AutopsiaConfig;
  try {
    config = JSON.parse(folder.readText(configPath)) as AutopsiaConfig;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return fail('read-error', t('cli.readError', { p0: reason }), { configPath });
  }
  const issues = validateConfig(config);
  if (issues.length > 0) return fail('invalid-config', t('cli.invalidConfig'), { configPath, issues });

  if (config.backend && !folder.isDirectory(path.resolve(opts.project ?? folder.root, config.backend))) return fail('read-error', t('cli.missingBackend', { p0: config.backend }), { configPath });

  const tsconfig = opts.tsconfig && path.resolve(opts.tsconfig);
  if (tsconfig && !folder.exists(tsconfig)) return fail('missing-tsconfig', t('cli.missingTsconfig', { p0: tsconfig }));
  return { ok: true, config, configPath };
}

const isTest = ({ path: file }: FileNode): boolean => /\.(test|spec)\.[cm]?[jt]sx?$/i.test(file);

function countByLayer(graph: FileNode[], config: AutopsiaConfig): Record<string, number> {
  return Object.fromEntries(config.layers.map(({ name }) => [name, graph.filter((node) => node.layer === name).length]));
}

/** Nadie ha dicho que quiera estas capas: lo que las contradice se sugiere, no se exige. */
const withoutDemands = (violations: Violation[]): Violation[] => violations.map((violation) => {
  if (violation.confidence === 'probable') return { ...violation, severity: 'warning' };
  if (LAYER_RULES.has(violation.rule)) return { ...violation, confidence: 'suggestion', severity: 'warning' };
  return violation.rule === 'contracts' ? { ...violation, confidence: 'probable', severity: 'warning' } : violation;
});

/** Une la deuda guardada con la que ya tenía la rama de destino, sin contar dos veces lo mismo. */
function withKnown(saved: Baseline | null, known: Violation[] | undefined): Baseline | null {
  if (!known) return saved;
  const { fresh } = applyBaseline(known, saved ?? createBaseline([], ''));
  return { version: 1, updatedAt: saved?.updatedAt ?? '', violations: [...(saved?.violations ?? []), ...createBaseline(fresh, '').violations] };
}

export function scanProject(ports: Ports, scanPath: string, opts: ScanProjectOptions = {}): ScanOutcome {
  const { openFolder, analyzer } = ports;
  const root = path.resolve(scanPath);
  const folder = openFolder(root);
  const loaded = loadConfig(ports, folder, opts);
  if (!loaded.ok) return loaded;
  const { config, configPath, proposal } = loaded;

  opts.onScanStart?.(root);
  const { graph, outside, inventory, issues } = analyzer.analyze(root, config, opts.tsconfig);
  const backend = config.backend ? analyzer.readRoutes(path.resolve(opts.project ?? root, config.backend)) : [];
  const evaluated = runRules(graph, config, { outside, backend });
  const found = proposal ? withoutDemands(evaluated) : evaluated;
  // Comentarios autopsia-ignore: las suprimidas solo se cuentan
  const allViolations = found.filter((v) => !v.suppressed);
  const suppressedCount = found.length - allViolations.length;

  // Baseline: las violaciones ya registradas se toleran; solo las nuevas cuentan
  const baseline = withKnown(opts.baseline === false ? null : loadBaseline(folder), opts.known);
  const { fresh: violations, tolerated } = baseline
    ? applyBaseline(allViolations, baseline)
    : { fresh: allViolations, tolerated: undefined };

  const filesByLayer = countByLayer(graph, config);
  const source = ports.sourceVersion(root);
  const result: Omit<ScanResult, 'readiness'> = {
    scannedAt: new Date().toISOString(),
    root,
    ...(source && { source }),
    technologies: ports.technologiesOf(root),
    strengths: strengthsOf({ violations, tolerated }, { graph, tests: outside, backend, config, isProposal: proposal !== undefined }),
    totalFiles: graph.length,
    filesByLayer,
    violations,
    tolerated,
    suppressedCount: suppressedCount > 0 ? suppressedCount : undefined,
    graph,
    analysis: computeAnalysisCoverage(graph, config, issues),
    configWarnings: [...detectConfigSmells(graph, config), ...detectSourceGaps(inventory)],
    // La salud refleja TODAS las violaciones (también las toleradas)
    healthByLayer: computeHealth({ violations: allViolations, filesByLayer, graph }),
  };
  return { ok: true, result: { ...result, readiness: computeReadiness(result, config) }, config, configPath, proposal, allViolations, tests: outside.filter(isTest), backend };
}
