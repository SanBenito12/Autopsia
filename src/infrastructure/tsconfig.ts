import * as fs from 'fs';
import * as path from 'path';
import { ts } from 'ts-morph';
import { TsconfigReport } from '../application/ports';
import { AnalysisIssue } from '../domain/types';
import { canonical, DiagnosticMessage } from '../shared/i18n';

export interface LoadedTsconfig extends TsconfigReport {
  options: ts.CompilerOptions;
}

const RN_MODULE_SUFFIXES = ['', '.ios', '.android', '.native', '.web'];

/** Los proyectos JavaScript declaran sus aliases en jsconfig.json. */
function defaultConfigPath(root: string): string {
  const tsconfig = path.join(root, 'tsconfig.json');
  const jsconfig = path.join(root, 'jsconfig.json');
  return !fs.existsSync(tsconfig) && fs.existsSync(jsconfig) ? jsconfig : tsconfig;
}

/**
 * `@/` y `~/` suelen declararse solo en Vite, Babel o Metro. Sin `paths` se
 * prueba la convención (src/ y la raíz) en vez de tomarlos por paquetes npm.
 */
function withConventionalAliases(options: ts.CompilerOptions, root: string): ts.CompilerOptions {
  if (options.paths) return options;
  const base = path.resolve(root).replace(/\\/g, '/');
  const targets = [`${base}/src/*`, `${base}/*`];
  return { ...options, paths: { '@/*': targets, '~/*': targets } };
}

/** Desde TypeScript 6 hay que pedir los @types: sin ellos no se sabe qué devuelve, por ejemplo, fs.promises. */
const ALL_TYPES = ['*'];

const FALLBACK_OPTIONS: ts.CompilerOptions = {
  types: ALL_TYPES,
  allowJs: true,
  jsx: ts.JsxEmit.ReactJSX,
  esModuleInterop: true,
  resolveJsonModule: true,
  skipLibCheck: true,
  moduleSuffixes: RN_MODULE_SUFFIXES,
};

/** Avisos que no cambian cómo se resuelven los imports. */
function isRelevant({ code, messageText }: ts.Diagnostic): boolean {
  // Autopsia selects its own TS/TSX files: an empty include/files set is not a loading failure.
  if (code === 18003 || code === 18002) return false;
  // A `lib` newer than the bundled TypeScript (TS6046 on --lib) cannot change how imports resolve.
  return code !== 6046 || !ts.flattenDiagnosticMessageText(messageText, '\n').includes("'--lib'");
}

const isMalformed = ({ code }: ts.Diagnostic): boolean => code < 2000 || code === 5023 || code === 5024;

/** Dentro del proyecto, como las demás rutas; fuera, entera. */
function shownPath(root: string, file: string): string {
  const relative = path.relative(root, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative.replace(/\\/g, '/');
}

function toIssue({ code, messageText, file, start }: ts.Diagnostic, filename: string, root: string): AnalysisIssue {
  const message: DiagnosticMessage = { code: 'doctor.tsconfigError', params: { p0: code } };
  return {
    kind: 'tsconfig-error',
    file: shownPath(root, file?.fileName ?? filename),
    ...(file && start !== undefined ? { line: file.getLineAndCharacterOfPosition(start).line + 1 } : {}),
    message: canonical(message),
    detail: ts.flattenDiagnosticMessageText(messageText, '\n'),
    diagnostic: { message },
  };
}

/** Resolve configuration through TypeScript, without typechecking application code. */
export function loadTsconfig(root: string, explicit?: string): LoadedTsconfig {
  const filename = (explicit ? path.resolve(explicit) : defaultConfigPath(root)).replace(/\\/g, '/');
  // Con configFilePath, los @types se buscan junto al proyecto y no en la carpeta desde la que se ejecuta Autopsia.
  const fallback = { ...FALLBACK_OPTIONS, configFilePath: filename };
  if (!fs.existsSync(filename) && !explicit) {
    return { path: filename, options: withConventionalAliases(fallback, root), issues: [], malformed: false };
  }
  const { config, error } = ts.readConfigFile(filename, ts.sys.readFile);
  const parsed = error ? undefined : ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(filename), undefined, filename);
  const diagnostics = error ? [error] : (parsed?.errors ?? []).filter(isRelevant);
  const options = parsed
    ? {
      ...parsed.options,
      allowJs: true,
      types: parsed.options.types ?? ALL_TYPES,
      moduleSuffixes: parsed.options.moduleSuffixes ?? RN_MODULE_SUFFIXES,
    }
    : fallback;
  return {
    path: filename,
    options: withConventionalAliases(options, root),
    malformed: diagnostics.some(isMalformed),
    issues: diagnostics.map((diagnostic) => toIssue(diagnostic, filename, root)),
  };
}
