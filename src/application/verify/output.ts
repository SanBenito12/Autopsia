import { t } from '../../shared/i18n';
import type { StepId } from './index';

const OUTPUT_LINES = 20;
/** Un archivo del proyecto; `> node lint.js` y `$ tsc` solo repiten la orden. */
const NAMES_FILE = /^(?![>$] ).*[\w-]\.(json|css|astro|vue|[cm]?[jt]sx?)\b/;
const STACK_LINE = /^\s+at |node_modules|^\s*(\d+ )?\||^ℹ /;
/** Lo que explica una prueba que falla viene justo debajo de su nombre. */
const DETAIL_LINES = 3;

/** Cómo señala cada herramienta un error de verdad. */
const MARKS: Partial<Record<StepId, RegExp>> = {
  types: /\berror TS\d+/,
  lint: /^\s+\d+:\d+\s+error\b/,
  tests: /^\s*(●|✖|✗|×|✕|FAIL\b|not ok\b)/,
};

/** El final de la salida y, si quedó más arriba, la primera línea que dice en qué archivo está el problema. */
function ending(all: string[]): string[] {
  const lines = all.filter((line) => !/^\s+at /.test(line));
  const last = lines.slice(-OUTPUT_LINES);
  const where = last.some((line) => NAMES_FILE.test(line)) ? undefined : lines.find((line) => NAMES_FILE.test(line));
  return where ? [where, '…', ...last] : last;
}

/** Línea de arriba con el archivo: ESLint lo escribe una vez y debajo pone sus errores. */
function headingOf(lines: string[], index: number): string[] {
  const above = lines.slice(0, index).reverse().find((line) => /^\S/.test(line));
  return above && NAMES_FILE.test(above) ? [above] : [];
}

function around(id: StepId, lines: string[], index: number): string[] {
  if (id === 'lint') return [...headingOf(lines, index), lines[index]];
  if (id !== 'tests') return [lines[index]];
  const rest = lines.slice(index + 1, index + 1 + DETAIL_LINES * 2);
  const end = rest.findIndex((line) => MARKS.tests?.test(line));
  return [lines[index], ...rest.slice(0, end < 0 ? undefined : end).filter((line) => !STACK_LINE.test(line)).slice(0, DETAIL_LINES)];
}

/** Los primeros errores, que son los que hay que arreglar; sin reconocer ninguno, el final de la salida. */
export function tellingLines(id: StepId, output: string): string {
  const lines = output.split('\n').map((line) => line.trimEnd()).filter((line) => line !== '');
  const mark = MARKS[id];
  const found = mark ? lines.flatMap((line, index) => mark.test(line) ? around(id, lines, index) : []) : [];
  if (found.length === 0) return ending(lines).join('\n');
  const unique = [...new Set(found)];
  return (unique.length > OUTPUT_LINES ? [...unique.slice(0, OUTPUT_LINES), '…'] : unique).join('\n');
}

const TOTALS: Partial<Record<StepId, RegExp[]>> = {
  lint: [/✖ \d+ problems? \((\d+) errors?/, /\bFound (\d+) errors?\b/],
  tests: [/^Tests:\s+(\d+) failed/m, /^\s*Tests\s+(\d+) failed/m, /^(?:#|ℹ) fail (\d+)$/m],
};

function countOf(id: StepId, output: string): number {
  if (id === 'types') return output.split('\n').filter((line) => MARKS.types?.test(line)).length;
  return Number((TOTALS[id] ?? []).map((total) => total.exec(output)?.[1]).find(Boolean) ?? 0);
}

/** ESLint y Biome no llegan a leer el código si su configuración tiene algo mal. */
const BROKEN_CONFIG = /Oops! Something went wrong|Invalid option.*config|configuration resulted in errors/i;

/** «146 errores», «2 tests fallan»; vacío si la herramienta no lo dice. */
export function failureCount(id: StepId, output: string): string[] {
  if (id === 'lint' && BROKEN_CONFIG.test(output)) return [t('verify.brokenLinter')];
  const count = countOf(id, output);
  return count > 0 ? [t(id === 'tests' ? 'verify.failedTests' : 'verify.errorCount', { p0: count })] : [];
}
