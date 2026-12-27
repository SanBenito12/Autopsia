import chalk from 'chalk';

export type Paint = (text: string) => string;

/** Color de un estado, venga de una fase, un veredicto o una verificación. */
function paintFor(isGood: boolean, isBad: boolean): Paint {
  if (isGood) return chalk.green;
  return isBad ? chalk.red : chalk.yellow;
}

export const boldFor = (isGood: boolean, isBad: boolean): Paint => (text) => paintFor(isGood, isBad)(chalk.bold(text));

const healthPaint = (percent: number): Paint => paintFor(percent >= 90, percent < 70);

/** Barra de progreso con su porcentaje, del color de la salud. */
export function healthBar(percent: number, width: number): string {
  const bar = '█'.repeat(Math.round(percent / (100 / width))).padEnd(width, '░');
  const paint = healthPaint(percent);
  return `${paint(bar)} ${paint(`${percent}%`)}`;
}

export const locationOf = ({ file, line }: { file?: string; line?: number }): string =>
  `${file ?? ''}${file && line ? `:${line}` : ''}`;

/** Agrupa respetando el orden de aparición. */
export function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}
