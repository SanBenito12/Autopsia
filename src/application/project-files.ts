import * as path from 'path';
import { BASELINE_FILE, Baseline, createBaseline } from '../domain/baseline';
import { isScanReport } from '../domain/comparison';
import { ScanResult, Violation } from '../domain/types';
import { t } from '../shared/i18n';
import { ProjectFolder } from './ports';

export const CONFIG_FILE = 'autopsia.config.json';

/** Lee un JSON; si está roto, el error dice qué archivo hay que arreglar. */
export function readJson(folder: ProjectFolder, file: string): unknown {
  const text = folder.readText(file);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(t('file.invalidJson', { p0: file, p1: error instanceof Error ? error.message : String(error) }));
  }
}

export const toJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export function resolveConfigPath(folder: ProjectFolder, config = CONFIG_FILE): string {
  if (path.isAbsolute(config)) return config;
  // The default config always belongs to the scanned project: never borrow the one in cwd.
  const isInProject = config === CONFIG_FILE || folder.exists(config);
  return isInProject ? path.join(folder.root, config) : path.resolve(config);
}

export const baselinePath = (root: string): string => path.join(root, BASELINE_FILE);

export function loadBaseline(folder: ProjectFolder): Baseline | null {
  return folder.exists(BASELINE_FILE) ? readJson(folder, BASELINE_FILE) as Baseline : null;
}

/** Guarda las violaciones actuales como baseline tolerado y devuelve su ruta. */
export function saveBaseline(folder: ProjectFolder, violations: Violation[]): string {
  folder.writeText(BASELINE_FILE, toJson(createBaseline(violations, new Date().toISOString())));
  return baselinePath(folder.root);
}

/** Reporte JSON de un escaneo anterior, para compararlo con el actual. */
export function loadReport(folder: ProjectFolder, file: string): ScanResult {
  const report = readJson(folder, file);
  if (!isScanReport(report)) throw new Error(t('compare.invalid'));
  return report;
}
