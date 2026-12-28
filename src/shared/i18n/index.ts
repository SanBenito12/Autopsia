/** Localized presentation. Canonical diagnostic text remains Spanish for v1 compatibility. */
import { en } from './en';
import { displayEs, es, MessageKey } from './es';
import { titleIn } from './titles';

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

/** `{p0}` es el dato; `{p0|cambio|cambios}`, la palabra que le toca según sea uno o varios. */
function interpolate(template: string, params: MessageParams): string {
  const agreed = template.replace(/\{(p\d+)\|([^|}]*)\|([^|}]*)\}/g, (_match, name: string, one: string, many: string) => Number(params[name]) === 1 ? one : many);
  return agreed.replace(/\{(p\d+)\}/g, (match, name) => hasOwn(params, name) ? String(params[name]) : match);
}

export function format(key: MessageKey, params: MessageParams = {}, language: Locale = locale): string {
  return interpolate(language === 'es' ? displayEs[key] ?? es[key] : en[key], params);
}
export const t = format;

/** Nombre corto de un problema, para cuando aparece en varios sitios. */
export const titleOf = (code: string, fallback: string, language: Locale = locale): string => titleIn(code, fallback, language);

/** Texto canónico, el que se guarda en los reportes. */
export const canonical = ({ code, params }: DiagnosticMessage): string => interpolate(es[code], params);

// Un reporte leído de disco puede traer códigos desconocidos o params ausentes.
function known(part?: DiagnosticMessage): part is DiagnosticMessage {
  return !!part && hasOwn(es, part.code) && !!part.params && typeof part.params === 'object';
}

export function canonicalText(part: DiagnosticMessage | undefined, fallback: string): string {
  return known(part) ? canonical(part) : fallback;
}

function render(part: DiagnosticMessage | undefined, fallback: string, language: Locale): string {
  return known(part) ? format(part.code, part.params, language) : fallback;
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
