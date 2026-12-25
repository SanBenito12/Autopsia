/** Localized presentation. Canonical diagnostic text remains Spanish for v1 compatibility. */
import { en } from './en';
import { es, MessageKey } from './es';

export { en, es };
export type { MessageKey };
export type Locale = 'en' | 'es';
export type MessageParams = Record<string, string | number>;
export interface DiagnosticMessage { code: MessageKey; params: MessageParams }
export interface Diagnostic { message: DiagnosticMessage; detail?: DiagnosticMessage }

let locale: Locale = 'en';
export function setLocale(value: Locale): void { locale = value; }
export function getLocale(): Locale { return locale; }

const hasOwn = (target: object, key: string): boolean => Object.prototype.hasOwnProperty.call(target, key);

export function format(key: MessageKey, params: MessageParams = {}, language: Locale = locale): string {
  return (language === 'es' ? es : en)[key].replace(/\{(p\d+)\}/g, (match, name) => hasOwn(params, name) ? String(params[name]) : match);
}
export const t = format;

/** Texto canónico, el que se guarda en los reportes. */
export const canonical = ({ code, params }: DiagnosticMessage): string => format(code, params, 'es');

function render(part: DiagnosticMessage | undefined, fallback: string, language: Locale): string {
  // Un reporte leído de disco puede traer códigos desconocidos o params ausentes.
  const isKnown = part && hasOwn(es, part.code) && part.params && typeof part.params === 'object';
  return isKnown ? format(part.code, part.params, language) : fallback;
}

/** Legacy reports intentionally retain their stored text when metadata is absent. */
export function present<T extends { message: string; detail?: string; diagnostic?: Diagnostic }>(value: T, language: Locale = locale): T {
  const { diagnostic, message, detail } = value;
  return {
    ...value,
    message: render(diagnostic?.message, message, language),
    ...(detail !== undefined ? { detail: render(diagnostic?.detail, detail, language) } : {}),
  };
}
