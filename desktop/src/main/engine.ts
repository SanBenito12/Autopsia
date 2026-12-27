/**
 * Proceso utilitario: ejecuta el motor de Autopsia (ts-morph es pesado) fuera
 * del proceso principal para que la ventana nunca se congele.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  createScanSession, scanProject, diagnose, initProject, measureConfigCoverage, saveBaseline, loadBaseline,
  compareReports, loadReport, generateHtml, violationEdges, analysisCoveragePercent, affectedByLayer,
  present, setLocale, format, DoctorIssue, ScanOutcome, ScanResult, ScanSuccess, Violation,
} from '@core/api';
import type { DoctorIssueView, DoctorView, InitPreset, InitPreview, Lang, ReportComparison, ScanResponse } from '../shared/types';

function presentResult(result: ScanResult, lang: Lang): ScanResult {
  return {
    ...result,
    violations: result.violations.map((v) => present(v, lang)),
    tolerated: result.tolerated?.map((v) => present(v, lang)),
    configWarnings: result.configWarnings?.map((w) => present(w, lang)),
    analysis: result.analysis && { ...result.analysis, issues: result.analysis.issues.map((i) => present(i, lang)) },
  };
}

/** Escaneo que debe salir bien para seguir: su error se muestra tal cual. */
function successful(outcome: ScanOutcome): ScanSuccess {
  if (!outcome.ok) throw new Error(outcome.error.message.trim());
  return outcome;
}

const session = createScanSession();

function scan(root: string, lang: Lang): ScanResponse {
  setLocale(lang);
  const started = Date.now();
  const outcome = session.scan(root);
  if (!outcome.ok) {
    const { error } = outcome;
    return { ok: false, error: { ...error, message: error.message.trim(), issues: error.issues?.map((i) => present(i, lang)) } };
  }
  return {
    ok: true,
    result: presentResult(outcome.result, lang),
    configPath: outcome.configPath,
    edges: violationEdges(outcome.result),
    affectedByLayer: affectedByLayer(outcome.result),
    coveragePercent: analysisCoveragePercent(outcome.result),
    hasBaseline: loadBaseline(outcome.result.root) !== null,
    durationMs: Date.now() - started,
  };
}

function doctor(root: string, lang: Lang): DoctorView {
  setLocale(lang);
  const { status, configPath, tsconfigPath, typescriptVersion, totalFiles, coverage, detected, issues, warnings } = diagnose(root);
  const view = (issue: DoctorIssue): DoctorIssueView => {
    const { message, detail } = present(issue, lang);
    return { code: issue.code, file: issue.file, line: issue.line, message, detail, recommendation: format(issue.recommendationCode, {}, lang) };
  };
  return {
    status, configPath, tsconfigPath, typescriptVersion, totalFiles,
    classifiedFiles: coverage?.classifiedFiles ?? null,
    detected: detected.map(({ name, folders }) => ({ name, folders })),
    issues: issues.map(view),
    warnings: warnings.map(view),
  };
}

const presetOption = (preset: InitPreset) => (preset === 'auto' ? undefined : preset);

function initPreview(root: string, preset: InitPreset): InitPreview {
  const { config, configPath, hasNoLayers } = initProject(root, false, { preset: presetOption(preset), dryRun: true });
  if (!config) throw new Error(`No configuration could be generated for ${root}`);
  return {
    configExists: fs.existsSync(configPath),
    configPath,
    json: JSON.stringify(config, null, 2),
    hasNoLayers: hasNoLayers === true,
    coverage: measureConfigCoverage(root, config),
  };
}

function initWrite(root: string, preset: InitPreset, force: boolean): { configPath: string } {
  const { status, configPath } = initProject(root, force, { preset: presetOption(preset) });
  if (status === 'exists') throw new Error('autopsia.config.json already exists');
  return { configPath };
}

function updateBaseline(root: string): { file: string; count: number } {
  const { result, allViolations } = successful(scanProject(root, { baseline: false }));
  return { file: saveBaseline(result.root, allViolations), count: allViolations.length };
}

function compare(root: string, reportPath: string, lang: Lang): ReportComparison {
  setLocale(lang);
  const previous = loadReport(reportPath);
  const comparison = compareReports(previous, successful(scanProject(root)).result);
  const translate = (violations: Violation[]) => violations.map((v) => present(v, lang));
  return {
    ...comparison,
    added: translate(comparison.added),
    resolved: translate(comparison.resolved),
    persistent: translate(comparison.persistent),
  };
}

function exportReport(root: string, outPath: string, kind: 'json' | 'html', lang: Lang): string {
  setLocale(lang);
  const { result } = successful(scanProject(root));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, kind === 'html' ? generateHtml(result) : `${JSON.stringify(result, null, 2)}\n`, 'utf-8');
  return outPath;
}

const operations = { clearSession: session.clear, scan, doctor, initPreview, initWrite, updateBaseline, compare, exportReport };
/** Contrato con EngineClient, que comprueba los argumentos de cada operación al compilar. */
export type EngineOperations = typeof operations;

interface Request {
  id: number;
  op: keyof EngineOperations;
  args: never[];
}

process.parentPort.on('message', ({ data }: { data: Request }) => {
  const { id, op, args } = data;
  try {
    const operation: (...args: never[]) => unknown = operations[op];
    process.parentPort.postMessage({ id, ok: true, value: operation(...args) });
  } catch (error) {
    process.parentPort.postMessage({ id, ok: false, message: error instanceof Error ? error.message : String(error) });
  }
});
