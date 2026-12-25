import { Locale } from '../shared/i18n';

const LOCALES: readonly string[] = ['en', 'es'];

/** Idioma pedido, leído antes de construir la ayuda. Commander sigue siendo quien interpreta los argumentos. */
export function requestedLanguage(argv: string[]): string {
  const end = argv.indexOf('--');
  const args = end === -1 ? argv : argv.slice(0, end);
  return args.reduce((language, arg, i) => {
    if (arg === '--lang') return args[i + 1] ?? '';
    return arg.startsWith('--lang=') ? arg.slice('--lang='.length) : language;
  }, 'en');
}

export const isLocale = (language: string): language is Locale => LOCALES.includes(language);
