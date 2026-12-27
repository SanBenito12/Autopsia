/** Cambios de una letra que separan dos textos (distancia de Levenshtein). */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [row, letter] of [...a].entries()) {
    const current = [row + 1];
    for (const [column, other] of [...b].entries()) {
      current.push(Math.min(previous[column + 1] + 1, current[column] + 1, previous[column] + (letter === other ? 0 : 1)));
    }
    previous = current;
  }
  return previous[b.length];
}

const normalize = (text: string): string => text.toLowerCase().replace(/[-_\s]/g, '');

/** La opción que casi seguro se quería escribir, o undefined si ninguna se parece. */
export function closest(text: string, options: Iterable<string>): string | undefined {
  const target = normalize(text);
  const ranked = [...new Set(options)].map((option) => {
    const candidate = normalize(option);
    const isPart = Math.min(candidate.length, target.length) > 3 && (candidate.includes(target) || target.includes(candidate));
    return { option, cost: isPart ? 1 : distance(target, candidate) };
  }).sort((a, b) => a.cost - b.cost);
  const best = ranked[0];
  return best && best.cost <= Math.max(1, Math.floor(target.length / 4)) ? best.option : undefined;
}
