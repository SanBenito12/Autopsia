export interface Keyed<T> {
  key: string;
  item: T;
}

/** Claves de React por contenido: si dos elementos dicen lo mismo, el repetido lleva su ordinal. */
export function keyed<T>(items: T[], textOf: (item: T) => string): Keyed<T>[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const text = textOf(item);
    const repeats = seen.get(text) ?? 0;
    seen.set(text, repeats + 1);
    return { item, key: repeats === 0 ? text : `${text}#${repeats}` };
  });
}

export const keyedText = (items: string[]): Keyed<string>[] => keyed(items, (text) => text);
