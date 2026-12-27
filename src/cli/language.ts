import { Locale } from '../shared/i18n';

const LOCALES: readonly string[] = ['en', 'es'];

interface Session {
  /** Alguien lee la salida en una terminal. */
  isTerminal: boolean;
  env: NodeJS.ProcessEnv;
  /** Idioma del sistema; en macOS y Windows no siempre hay variable LANG. */
  system: string;
}

/**
 * Idioma del sistema, solo para personas: en CI o en un pipe la salida sigue en
 * inglés para que no cambie según la máquina.
 */
export function systemLanguage({ isTerminal, env, system }: Session): Locale {
  if (!isTerminal || env.CI) return 'en';
  return /^es([-_.]|$)/i.test(env.LC_ALL || env.LC_MESSAGES || env.LANG || system) ? 'es' : 'en';
}

/** Idioma pedido, leído antes de construir la ayuda. Commander sigue siendo quien interpreta los argumentos. */
export function requestedLanguage(argv: string[], fallback: Locale = 'en'): string {
  const end = argv.indexOf('--');
  const args = end === -1 ? argv : argv.slice(0, end);
  return args.reduce((language, arg, i) => {
    if (arg === '--lang') return args[i + 1] ?? '';
    return arg.startsWith('--lang=') ? arg.slice('--lang='.length) : language;
  }, fallback as string);
}

export const isLocale = (language: string): language is Locale => LOCALES.includes(language);
