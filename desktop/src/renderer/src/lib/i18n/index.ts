import type { Lang } from '@shared/types';
import { en } from './en';
import { es, type Key } from './es';

export type { Key };
const dictionary = { es, en };

export function makeT(lang: Lang) {
  return (key: Key, ...params: (string | number)[]) =>
    dictionary[lang][key].replace(/\{(\d)\}/g, (_match, index) => String(params[Number(index)] ?? ''));
}
export type T = ReturnType<typeof makeT>;

/** «tipos, lint y tests» */
export const listed = (items: string[], lang: Lang): string => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
