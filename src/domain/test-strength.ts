/**
 * Un test útil falla cuando el código deja de hacer lo que debe. Se comprueba
 * rompiendo el código a propósito, un cambio cada vez, en una copia.
 */
export type ChangeKind =
  | 'middleware' | 'guard' | 'condition' | 'comparison' | 'logic' | 'status'
  | 'filter' | 'call' | 'math' | 'empty' | 'boolean';

export interface CodeChange {
  file: string;
  line: number;
  kind: ChangeKind;
  start: number;
  end: number;
  /** Texto que ocupa el lugar de [start, end). */
  replacement: string;
  before: string;
  /** Vacío cuando el cambio consiste en quitar algo. */
  after: string;
}

/** detected: algún test falló · missed: todos siguieron en verde · untested: ningún test usa el archivo */
export type ChangeOutcome = 'detected' | 'missed' | 'untested' | 'invalid';

export interface TestedChange extends CodeChange {
  outcome: ChangeOutcome;
}

/** Primero lo que más daño haría en producción si nadie se entera. */
const PRIORITY: ChangeKind[] = [
  'middleware', 'guard', 'condition', 'comparison', 'logic', 'status', 'filter', 'call', 'math', 'empty', 'boolean',
];

const byRisk = (a: CodeChange, b: CodeChange): number =>
  PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind) || a.start - b.start;

/** Lo más arriesgado de cada archivo primero, y un archivo cada vez: si falta tiempo, todos tuvieron su turno. */
export function pickChanges(changes: CodeChange[], max: number): CodeChange[] {
  const files = new Map<string, CodeChange[]>();
  for (const change of [...changes].sort(byRisk)) files.set(change.file, [...files.get(change.file) ?? [], change]);
  const turns = [...files.values()].flatMap((list) => list.map((change, turn) => ({ change, turn })));
  return turns.sort((a, b) => a.turn - b.turn).slice(0, max).map(({ change }) => change);
}

export const inReadingOrder = <T extends CodeChange>(changes: T[]): T[] =>
  [...changes].sort((a, b) => a.file.localeCompare(b.file) || a.start - b.start);

export const applyChange = (text: string, { start, end, replacement }: CodeChange): string =>
  text.slice(0, start) + replacement + text.slice(end);

export interface Score {
  detected: number;
  total: number;
  percent: number;
}

/** Un archivo sin tests cuenta como no detectado; un cambio que no compila no cuenta. */
export function scoreOf(changes: TestedChange[]): Score {
  const valid = changes.filter(({ outcome }) => outcome !== 'invalid');
  const detected = valid.filter(({ outcome }) => outcome === 'detected').length;
  return { detected, total: valid.length, percent: valid.length > 0 ? Math.floor((detected / valid.length) * 100) : 0 };
}
