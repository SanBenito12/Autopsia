import * as path from 'path';
import { matchingEvidence } from '../domain/classifier';
import { validateConfig } from '../domain/config-validation';
import { computeAnalysisCoverage } from '../domain/coverage';
import { detectConfigSmells, detectSourceGaps } from '../domain/smells';
import { AnalysisCoverage, AnalysisIssue, AutopsiaConfig } from '../domain/types';
import { canonical, DiagnosticMessage, format, MessageKey, t } from '../shared/i18n';
import { DetectedLayer, detectLayers } from './init/layer-detection';
import { Ports, ProjectFolder } from './ports';
import { resolveConfigPath } from './project-files';

type IssueCode = AnalysisIssue['kind'] | 'missing-config';

export interface DoctorIssue extends Omit<AnalysisIssue, 'kind'> {
  code: IssueCode;
  recommendation: string;
  recommendationCode: MessageKey;
  matches?: ReturnType<typeof matchingEvidence>;
}

interface Diagnosis {
  status: 'ready' | 'incomplete' | 'error';
  totalFiles: number;
  coverage: AnalysisCoverage | null;
  issues: DoctorIssue[];
  /** Configuración válida pero sospechosa: no cambia el estado, avisa. */
  warnings: DoctorIssue[];
}

export interface DoctorReport extends Diagnosis {
  schemaVersion: 1;
  root: string;
  configPath: string;
  tsconfigPath: string;
  typescriptVersion: string;
  detected: DetectedLayer[];
}

const RECOMMENDATIONS: Record<IssueCode, MessageKey> = {
  'missing-config': 'doctor.initFix', 'invalid-config': 'doctor.configFix',
  'tsconfig-error': 'doctor.tsconfigFix', 'empty-project': 'doctor.emptyFix',
  'unclassified-file': 'doctor.classifyFix', 'ambiguous-layer': 'doctor.ambiguousFix',
  'unresolved-import': 'doctor.importFix', 'unanalyzable-import': 'doctor.computedFix',
  'config-smell': 'doctor.smellFix',
};

const EMPTY_CONFIG: AutopsiaConfig = { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] };

function advise({ kind, ...issue }: Omit<AnalysisIssue, 'kind'> & { kind: IssueCode }, config?: AutopsiaConfig): DoctorIssue {
  const recommendationCode = RECOMMENDATIONS[kind];
  const matches = kind === 'ambiguous-layer' && issue.file && config ? matchingEvidence(issue.file, config) : undefined;
  return { ...issue, code: kind, recommendationCode, recommendation: format(recommendationCode, {}, 'es'), ...(matches && { matches }) };
}

/** Sin una configuración utilizable no hay análisis: solo se explica qué falta. */
function blocked(issues: DoctorIssue[], status: Diagnosis['status'] = 'error', totalFiles = 0): Diagnosis {
  return { status, totalFiles, coverage: null, issues, warnings: [] };
}

function parseConfig(folder: ProjectFolder, configPath: string): AutopsiaConfig | DoctorIssue[] {
  try {
    const config = JSON.parse(folder.readText(configPath)) as AutopsiaConfig;
    const invalid = validateConfig(config);
    return invalid.length > 0 ? invalid.map((issue) => advise(issue)) : config;
  } catch (error) {
    const message: DiagnosticMessage = { code: 'cli.invalidConfig', params: {} };
    return [advise({ kind: 'invalid-config', file: configPath, message: canonical(message).trim(), diagnostic: { message }, detail: String(error) })];
  }
}

function examine({ analyzer }: Ports, folder: ProjectFolder, configPath: string, tsconfigFile?: string): Diagnosis {
  const { root } = folder;
  const tsconfig = analyzer.loadTsconfig(root, tsconfigFile);
  const incomplete = tsconfig.malformed ? 'error' : 'incomplete';
  if (!folder.exists(configPath)) {
    const message: DiagnosticMessage = { code: 'doctor.missing', params: {} };
    const missing = advise({ kind: 'missing-config', message: canonical(message), diagnostic: { message } });
    const totalFiles = analyzer.buildGraph(root, EMPTY_CONFIG, tsconfigFile).length;
    return blocked([missing, ...tsconfig.issues.map((issue) => advise(issue))], incomplete, totalFiles);
  }

  const config = parseConfig(folder, configPath);
  if (Array.isArray(config)) return blocked(config);

  const graph = analyzer.buildGraph(root, config, tsconfigFile);
  const coverage = computeAnalysisCoverage(graph, config, tsconfig.issues);
  const smells = [...detectConfigSmells(graph, config), ...detectSourceGaps(analyzer.inventorySources(root, config))];
  return {
    status: coverage.complete && !tsconfig.malformed ? 'ready' : incomplete,
    totalFiles: graph.length,
    coverage,
    issues: coverage.issues.map((issue) => advise(issue, config)),
    // `kind` repite `code`: forma parte del JSON publicado en schemaVersion 1.
    warnings: smells.map((smell) => ({ ...advise(smell), kind: smell.kind })),
  };
}

export function diagnose(ports: Ports, root: string, configFile?: string, tsconfigFile?: string): DoctorReport {
  const folder = ports.openFolder(root);
  if (!folder.isDirectory('')) throw new Error(t('cli.missingPath', { p0: root }));
  const tsconfig = tsconfigFile && path.resolve(tsconfigFile);
  if (tsconfig && !folder.exists(tsconfig)) throw new Error(t('cli.missingTsconfig', { p0: tsconfig }));

  const configPath = resolveConfigPath(folder, configFile);
  return {
    schemaVersion: 1,
    root,
    configPath,
    tsconfigPath: ports.analyzer.loadTsconfig(root, tsconfigFile).path,
    typescriptVersion: ports.analyzer.typescriptVersion,
    detected: detectLayers(folder),
    ...examine(ports, folder, configPath, tsconfigFile),
  };
}
