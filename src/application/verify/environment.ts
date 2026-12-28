import { t } from '../../shared/i18n';
import { Command, ProjectFolder } from '../ports';
import { installCommand, isInstalled, MANAGERS, missingPackages, prismaGenerate, prismaOutput } from './packages';

/** Lo que se puede hacer desde aquí para que la comprobación corra. */
export interface Remedy {
  kind: 'install' | 'prisma';
  command: Command;
}

export interface Lack {
  detail: string;
  remedy?: Remedy;
}

/** Falta el programa que ejecuta el script: las dependencias no están instaladas en este equipo. */
const NOT_INSTALLED = /command not found|: not found\b|is not recognized as an internal/i;
const NO_PROGRAM = /\bspawn (\S+) ENOENT/;

/** Una prueba que corrió y falló: eso ya no es culpa del equipo. */
const TEST_FAILED = /^\s*Tests:?\s.*\b\d+ failed|AssertionError|expect\(received\)/m;
const ASSERTION = /AssertionError|expect\(received\)/;
const ERRORS = /^\s*(?:\w*Error): (.+)$/gm;
const VARIABLE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;
const IS_ABSENT = /\b(falta|obligatori[ao]|requerid[ao]|requiere|necesita|no (está|esta|ha sido) (definid|configurad)[ao]|missing|required|must be set|not (set|defined|found|configured|provided)|undefined)\b/i;
const NO_MODULE = /Cannot find (?:module|package) ['"]([^'"]+)['"]/g;
/** El cliente de Prisma siempre exporta `PrismaClient`: si no está, es que nadie lo generó. */
const NO_PRISMA_CLIENT = /did not initialize yet[\s\S]{0,120}prisma generate|@prisma\/client["']* has no exported member ["'](PrismaClient|Prisma)["']/;
const NO_DATABASE = /ECONNREFUSED|Can't reach database server/;
const OTHER_NODE = /ERR_PNPM_UNSUPPORTED_ENGINE|The engine "node" is incompatible/;

const messagesIn = (output: string): string[] => [...output.matchAll(ERRORS)].map(([, message]) => message);

/** Las variables de entorno que faltan, si son lo único que impidió ejecutar el comando. */
function absentVariables(output: string): string[] {
  if (TEST_FAILED.test(output)) return [];
  const names = messagesIn(output).map((message) => IS_ABSENT.test(message) ? VARIABLE.exec(message)?.[0] : undefined);
  return names.every((name) => name !== undefined) ? [...new Set(names)] : [];
}

/** Dirección de la base de datos que no contesta, si ninguna prueba falla por otra cosa. */
function silentDatabase(output: string): string | undefined {
  const messages = messagesIn(output);
  const isOnlyCause = messages.length > 0 && !ASSERTION.test(output) && messages.every((message) => NO_DATABASE.test(message));
  return isOnlyCause ? /[\w.:-]+:\d{2,5}\b/.exec(messages[0])?.[0] ?? '' : undefined;
}

const packageOf = (specifier: string): string => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

function lacksPrisma(output: string, project: ProjectFolder): boolean {
  if (NO_PRISMA_CLIENT.test(output)) return true;
  const folder = prismaOutput(project);
  const modules = [...output.matchAll(NO_MODULE)].map(([, specifier]) => specifier);
  return folder !== undefined && !project.exists(folder) && modules.some((specifier) => specifier.includes(folder.split(/[\\/]/).pop() ?? folder));
}

/** Paquetes que el proyecto declara, no están instalados y hacen falta para lo que se intentó. */
function absentPackages(output: string, project: ProjectFolder): string[] {
  const wanted = new Set([...output.matchAll(NO_MODULE)].map(([, specifier]) => packageOf(specifier)));
  return wanted.size === 0 ? [] : missingPackages(project).filter((name) => wanted.has(name));
}

/** Lo que le falta a este equipo para ejecutar el comando, o undefined si lo que falla es el proyecto. */
export function lackingHere(output: string, { label, program }: Command, project: ProjectFolder): Lack | undefined {
  const install: Remedy = { kind: 'install', command: installCommand(project) };
  if (NO_PROGRAM.test(output) && MANAGERS.includes(program)) return { detail: t('verify.noProgram', { p0: program }) };
  if (OTHER_NODE.test(output)) return { detail: t('verify.otherNode', { p0: process.version }) };
  if (NOT_INSTALLED.test(output)) return { detail: t('verify.notInstalled', { p0: label }), remedy: install };
  if (lacksPrisma(output, project)) {
    const command = prismaGenerate(project);
    return { detail: t('verify.noPrismaClient'), remedy: command && isInstalled(project, 'prisma') ? { kind: 'prisma', command } : install };
  }
  const packages = absentPackages(output, project);
  if (packages.length > 0) return { detail: t('verify.missingPackages', { p0: packages.slice(0, 3).join(', '), p1: packages.length }), remedy: install };
  const database = silentDatabase(output);
  if (database !== undefined) return { detail: t('verify.noDatabase', { p0: database }) };
  const variables = absentVariables(output);
  return variables.length > 0 ? { detail: t('verify.missingVariable', { p0: variables.join(', '), p1: variables.length }) } : undefined;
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
