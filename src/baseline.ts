import { t } from "./i18n";
import chalk from 'chalk';
import * as fs from 'fs';
import * as path from 'path';
import { Violation } from './types';

/**
 * Baseline de violaciones para adopción en proyectos legacy.
 *
 * `autopsia scan . --update-baseline` guarda las violaciones actuales en
 * autopsia-baseline.json. En scans posteriores, las violaciones que ya
 * estaban en el baseline se reportan como "toleradas" y no fallan --ci;
 * solo las nuevas cuentan.
 *
 * Formato estable: regla + archivo + mensaje + detalle, SIN números de
 * línea (para que el baseline no se invalide con cualquier edición) y con
 * separadores POSIX (para que sea portable entre SO).
 */

export const BASELINE_FILE = 'autopsia-baseline.json';

export interface BaselineEntry {
  rule: string;
  file: string;
  message: string;
  detail?: string;
}

export interface Baseline {
  version: 1;
  updatedAt: string;
  violations: BaselineEntry[];
}

/** Normaliza separadores de Windows para que el baseline sea portable. */
function posix(s: string): string {
  return s.replace(/\\/g, '/');
}

export function toEntry(v: Violation): BaselineEntry {
  const entry: BaselineEntry = {
    rule: v.rule,
    file: posix(v.file),
    message: posix(v.message),
  };
  if (v.detail) entry.detail = posix(v.detail);
  return entry;
}

/** Reglas cuyo mensaje incluye una medida: 262 y 263 líneas son la misma deuda. */
const MEASURED_RULES = new Set(['component-size', 'clean-code']);

/** Identidad estable de una violación (sin severidad, línea ni medidas). */
export function keyOf(v: BaselineEntry): string {
  const message = MEASURED_RULES.has(v.rule) ? v.message.replace(/(?<![\p{L}\d_$])\d+/gu, '#') : v.message;
  return JSON.stringify([v.rule, v.file, message, v.detail ?? '']);
}

export function baselinePath(root: string): string {
  return path.join(root, BASELINE_FILE);
}

export function loadBaseline(root: string): Baseline | null {
  const file = baselinePath(root);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

/** Guarda el snapshot de violaciones actuales como baseline tolerado. */
export function saveBaseline(root: string, violations: Violation[]): string {
  const baseline: Baseline = {
    version: 1,
    updatedAt: new Date().toISOString(),
    violations: violations.map(toEntry),
  };
  const file = baselinePath(root);
  fs.writeFileSync(file, JSON.stringify(baseline, null, 2) + '\n', 'utf-8');
  return file;
}

/**
 * Separa las violaciones en nuevas (no estaban en el baseline) y
 * toleradas (ya registradas — no cuentan para --ci).
 */
export function applyBaseline(
  violations: Violation[],
  baseline: Baseline
): { fresh: Violation[]; tolerated: Violation[] } {
  const known = new Map<string, number>();
  for (const entry of baseline.violations) {
    const key = keyOf(entry);
    known.set(key, (known.get(key) ?? 0) + 1);
  }
  const fresh: Violation[] = [];
  const tolerated: Violation[] = [];

  for (const v of violations) {
    const key = keyOf(toEntry(v));
    const remaining = known.get(key) ?? 0;
    (remaining > 0 ? tolerated : fresh).push(v);
    if (remaining > 0) known.set(key, remaining - 1);
  }
  return { fresh, tolerated };
}

/** Salida en consola tras guardar el baseline. */
export function printBaselineSaved(file: string, count: number): void {
  console.log(chalk.green(t("baseline.saved", {p0: file})));
  console.log(
    chalk.gray(
      t("baseline.hint", {p0: count})
    )
  );
  console.log('');
}
