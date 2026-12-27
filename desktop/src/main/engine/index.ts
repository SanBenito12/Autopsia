/**
 * Proceso utilitario: ejecuta el motor de Autopsia (ts-morph es pesado) fuera
 * del proceso principal para que la ventana nunca se congele.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  checkRelease, compareReports, createScanSession, diagnose, fingerprintOf, generateHtml, initProject, loadReport, measureConfigCoverage,
  saveBaseline, scanProject, ScanOutcome, ScanSuccess, setLocale, sourceVersion, SourceVersion, verifyProject,
} from '@core/api';
import type {
  BranchPair, ComparisonView, DoctorView, EngineEvent, InitPreset, InitPreview, Lang, ReadyView, ReleaseResponse, ScanResponse,
} from '../../shared/types';
import { useUserPath } from './user-path';
import { checkView, comparisonView, doctorView, failView, readyView, releaseView, scanView } from './views';

const READY_TIMEOUT_SECONDS = 1800;
/** Sin configuración se usan las capas detectadas: abrir un proyecto no debe pedir nada a cambio. */
const SCAN_OPTIONS = { detect: true };

const emit = (event: EngineEvent) => process.parentPort.postMessage({ event });

/** Escaneo que debe salir bien para seguir: su error se muestra tal cual. */
function successful(outcome: ScanOutcome): ScanSuccess {
  if (!outcome.ok) throw new Error(outcome.error.message.trim());
  return outcome;
}

const session = createScanSession();

function scan(root: string, lang: Lang): ScanResponse {
  setLocale(lang);
  const started = Date.now();
  const outcome = session.scan(root, SCAN_OPTIONS);
  return outcome.ok ? scanView(outcome, lang, Date.now() - started) : failView(outcome.error, lang);
}

let running: AbortController | undefined;

function cancelReady(): void {
  running?.abort();
}

/** Corre lo que el proyecto tiene para demostrar que funciona. null si se canceló. */
async function ready(root: string, lang: Lang): Promise<ReadyView | null> {
  cancelReady();
  const own = new AbortController();
  running = own;
  setLocale(lang);
  await useUserPath();
  const before = fingerprintOf(root);
  const report = await verifyProject(root, {
    release: true, timeoutSeconds: READY_TIMEOUT_SECONDS, signal: own.signal,
    onStep: (id) => emit({ kind: 'check-started', root, id }),
    onStepDone: (step) => { if (!own.signal.aborted) emit({ kind: 'check-done', root, check: checkView(step) }); },
  });
  if (own.signal.aborted) return null;
  // Si alguien edita mientras tanto, el resultado no vale para lo que hay ahora
  const after = fingerprintOf(root);
  return readyView(report, before === after ? after : '', lang);
}

function release(root: string, { from, to }: BranchPair, lang: Lang): ReleaseResponse {
  setLocale(lang);
  const outcome = checkRelease(root, { from, to });
  return outcome.ok ? { ok: true, release: releaseView(outcome.report, outcome.branches, lang) } : outcome;
}

const source = (root: string): SourceVersion | null => sourceVersion(root) ?? null;

function doctor(root: string, lang: Lang): DoctorView {
  setLocale(lang);
  return doctorView(diagnose(root), lang);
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
  const { result, allViolations } = successful(scanProject(root, { ...SCAN_OPTIONS, baseline: false }));
  return { file: saveBaseline(result.root, allViolations), count: allViolations.length };
}

function compare(root: string, reportPath: string, lang: Lang): ComparisonView {
  setLocale(lang);
  const previous = loadReport(reportPath);
  const { result } = successful(scanProject(root, SCAN_OPTIONS));
  const comparison = compareReports(previous, result);
  return {
    ...comparison, ...comparisonView(comparison, lang),
    ...(previous.source && { previousSource: previous.source }),
    ...(result.source && { source: result.source }),
  };
}

function exportReport(root: string, outPath: string, kind: 'json' | 'html', lang: Lang): string {
  setLocale(lang);
  const { result } = successful(scanProject(root, SCAN_OPTIONS));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, kind === 'html' ? generateHtml(result) : `${JSON.stringify(result, null, 2)}\n`, 'utf-8');
  return outPath;
}

const operations = {
  clearSession: session.clear, scan, ready, cancelReady, release, source, doctor, initPreview, initWrite, updateBaseline, compare, exportReport,
};
/** Contrato con EngineClient, que comprueba los argumentos de cada operación al compilar. */
export type EngineOperations = typeof operations;

interface Request {
  id: number;
  op: keyof EngineOperations;
  args: never[];
}

async function answer({ id, op, args }: Request): Promise<void> {
  try {
    const operation: (...args: never[]) => unknown = operations[op];
    process.parentPort.postMessage({ id, ok: true, value: await operation(...args) });
  } catch (error) {
    process.parentPort.postMessage({ id, ok: false, message: error instanceof Error ? error.message : String(error) });
  }
}

process.parentPort.on('message', ({ data }: { data: Request }) => { void answer(data); });
