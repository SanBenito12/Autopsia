import { t } from '../../shared/i18n';

/** Falta el programa que ejecuta el script: las dependencias no están instaladas en este equipo. */
const NOT_INSTALLED = /command not found|: not found\b|is not recognized as an internal/i;

/** Una prueba que corrió y falló: eso ya no es culpa del equipo. */
const TEST_FAILED = /^\s*Tests:?\s.*\b\d+ failed|AssertionError|expect\(received\)/m;
const ERRORS = /^\s*(?:\w*Error): (.+)$/gm;
const VARIABLE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;
const IS_ABSENT = /\b(falta|obligatori[ao]|requerid[ao]|requiere|necesita|no (está|esta|ha sido) (definid|configurad)[ao]|missing|required|must be set|not (set|defined|found|configured|provided)|undefined)\b/i;

/** Las variables de entorno que faltan, si son lo único que impidió ejecutar el comando. */
function absentVariables(output: string): string[] {
  if (TEST_FAILED.test(output)) return [];
  const errors = [...output.matchAll(ERRORS)].map(([, message]) => message);
  const names = errors.map((message) => IS_ABSENT.test(message) ? VARIABLE.exec(message)?.[0] : undefined);
  return names.every((name) => name !== undefined) ? [...new Set(names)] : [];
}

/** Lo que le falta a este equipo para ejecutar el comando, o undefined si lo que falla es el proyecto. */
export function lackingHere(output: string, label: string): string | undefined {
  if (NOT_INSTALLED.test(output)) return t('verify.notInstalled', { p0: label });
  const variables = absentVariables(output);
  return variables.length > 0 ? t('verify.missingVariable', { p0: variables.join(', '), p1: variables.length }) : undefined;
}

/** Lo que escribe Autopsia en la carpeta del proyecto. */
const OWN_FILES: ReadonlySet<string> = new Set(['autopsia.config.json', 'autopsia-report.json', 'autopsia-baseline.json', 'autopsia.plan.json']);
/** Un archivo al principio de la línea: así encabezan sus errores Biome, ESLint, Prettier y compañía. */
const REPORTED_FILE = /^\s*(?:\[\w+\] )?((?:[^\s:]*[\\/])?[\w.-]+\.(?:json|css|astro|vue|[cm]?[jt]sx?))\b/gm;

/** Los archivos de Autopsia que hacen fallar el linter, si no falla por ninguno del proyecto. */
export function ownFilesAtFault(output: string): string[] {
  const names = [...new Set([...output.matchAll(REPORTED_FILE)].map(([, file]) => file.split(/[\\/]/).pop() ?? file))];
  return names.every((name) => OWN_FILES.has(name)) ? names : [];
}
