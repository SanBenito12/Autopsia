import type { Lang } from '@shared/types';
import { en } from './en';
import { es, type Key } from './es';

export type { Key };
const dictionary = { es, en };

export function makeT(lang: Lang) {
  return (key: Key, ...params: (string | number)[]) =>
    dictionary[lang][key]
      // `{0|problema|problemas}`: la palabra que le toca al número
      .replace(/\{(\d)\|([^|}]*)\|([^|}]*)\}/g, (_match, index, one: string, many: string) => Number(params[Number(index)]) === 1 ? one : many)
      .replace(/\{(\d)\}/g, (_match, index) => String(params[Number(index)] ?? ''));
}
export type T = ReturnType<typeof makeT>;

/** «tipos, lint y tests» */
export const listed = (items: string[], lang: Lang): string => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
