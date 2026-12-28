import { canonicalText } from '../shared/i18n';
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
 * separadores POSIX (para que sea portable entre SO). Al aceptar uno solo sí
 * se guarda su línea, que sirve para distinguirlo de otro igual en ese archivo.
 */

export const BASELINE_FILE = 'autopsia-baseline.json';

export interface BaselineEntry {
  rule: string;
  file: string;
  message: string;
  detail?: string;
  /** Solo en los que se aceptaron uno a uno: distingue dos iguales en el mismo archivo. */
  line?: number;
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
    message: posix(canonicalText(v.diagnostic?.message, v.message)),
  };
  if (v.detail) entry.detail = posix(canonicalText(v.diagnostic?.detail, v.detail));
  return entry;
}

/** Reglas cuyo mensaje incluye una medida: 262 y 263 líneas son la misma deuda. */
const MEASURED_RULES = new Set(['component-size', 'clean-code']);

/** Identidad estable de una violación (sin severidad, línea ni medidas). */
function keyOf(v: BaselineEntry): string {
  const message = MEASURED_RULES.has(v.rule) ? v.message.replace(/(?<![\p{L}\d_$])\d+/gu, '#') : v.message;
  return JSON.stringify([v.rule, posix(v.file), posix(message), posix(v.detail ?? '')]);
}

/** Snapshot de las violaciones actuales como deuda tolerada. */
export const createBaseline = (violations: Violation[], updatedAt: string): Baseline => ({
  version: 1,
  updatedAt,
  violations: violations.map(toEntry),
});

const distance = (line: number | undefined, target: number): number => line === undefined ? Infinity : Math.abs(line - target);

/** El que está más cerca de esa línea: al editar el archivo se mueve un poco. Sin línea, el primero. */
const closest = <T extends { line?: number }>(items: T[], line: number | undefined): T | undefined =>
  line === undefined ? items[0] : items.reduce<T | undefined>((best, item) => !best || distance(item.line, line) < distance(best.line, line) ? item : best, undefined);

const sameAs = (key: string) => (entry: BaselineEntry): boolean => keyOf(entry) === key;

/** Añade un solo hallazgo a los aceptados. Pedirlo dos veces no acepta dos. */
export function withAccepted({ violations }: Baseline, violation: Violation, updatedAt: string): Baseline {
  const entry: BaselineEntry = { ...toEntry(violation), ...(violation.line !== undefined && { line: violation.line }) };
  const isKnown = violations.filter(sameAs(keyOf(entry))).some(({ line }) => line !== undefined && line === entry.line);
  return { version: 1, updatedAt, violations: isKnown ? violations : [...violations, entry] };
}

/** Vuelve a contar un hallazgo que se aceptó. */
export function withoutAccepted({ violations }: Baseline, violation: Violation, updatedAt: string): Baseline {
  const gone = closest(violations.filter(sameAs(keyOf(toEntry(violation)))), violation.line);
  return { version: 1, updatedAt, violations: violations.filter((entry) => entry !== gone) };
}

/**
 * Separa las violaciones en nuevas (no estaban en el baseline) y
 * toleradas (ya registradas — no cuentan para --ci).
 */
export function applyBaseline(
  violations: Violation[],
  baseline: Baseline
): { fresh: Violation[]; tolerated: Violation[] } {
  const waiting = new Map<string, { index: number; line?: number }[]>();
  violations.forEach((violation, index) => {
    const key = keyOf(toEntry(violation));
    waiting.set(key, [...(waiting.get(key) ?? []), { index, line: violation.line }]);
  });
  const accepted = new Set<number>();
  // Los que saben su línea eligen antes que los que valen para cualquiera
  const entries = [...baseline.violations].sort((a, b) => Number(a.line === undefined) - Number(b.line === undefined));
  for (const entry of entries) {
    const key = keyOf(entry);
    const same = waiting.get(key) ?? [];
    const match = closest(same, entry.line);
    if (!match) continue;
    accepted.add(match.index);
    waiting.set(key, same.filter((candidate) => candidate !== match));
  }
  return { fresh: violations.filter((_, index) => !accepted.has(index)), tolerated: violations.filter((_, index) => accepted.has(index)) };
}
