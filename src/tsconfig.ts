import * as fs from 'fs';
import * as path from 'path';
import { ts } from 'ts-morph';
import { AnalysisIssue } from './types';
import { format } from './i18n';

export interface LoadedTsconfig {
  path: string;
  options: ts.CompilerOptions;
  issues: AnalysisIssue[];
  malformed: boolean;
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

/** Resolve configuration through TypeScript, without typechecking application code. */
export function loadTsconfig(root: string, explicit?: string): LoadedTsconfig {
  const filename = (explicit ? path.resolve(explicit) : defaultConfigPath(root)).replace(/\\/g, '/');
  const fallback: ts.CompilerOptions = {
    allowJs: true,
    jsx: ts.JsxEmit.ReactJSX,
    esModuleInterop: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    moduleSuffixes: RN_MODULE_SUFFIXES,
  };
  if (!fs.existsSync(filename) && !explicit) return { path: filename, options: withConventionalAliases(fallback, root), issues: [], malformed: false };
  const read = ts.readConfigFile(filename, ts.sys.readFile);
  const basePath = path.dirname(filename).replace(/\\/g, '/');
  const parsed = read.error ? undefined : ts.parseJsonConfigFileContent(read.config, ts.sys, basePath, undefined, filename);
  // Autopsia selects its own TS/TSX files: an empty include/files set is not a loading failure.
  // A `lib` newer than the bundled TypeScript (TS6046 on --lib) cannot change how imports resolve.
  const isUnknownLib = (d: ts.Diagnostic) => d.code === 6046 && ts.flattenDiagnosticMessageText(d.messageText, '\n').includes("'--lib'");
  const diagnostics = read.error ? [read.error] : (parsed?.errors ?? []).filter(d => d.code !== 18003 && d.code !== 18002 && !isUnknownLib(d));
  const options: ts.CompilerOptions = parsed?.options
    ? { ...parsed.options, allowJs: true, moduleSuffixes: parsed.options.moduleSuffixes ?? RN_MODULE_SUFFIXES }
    : fallback;
  return { path: filename, options: withConventionalAliases(options, root),
    malformed: diagnostics.some(d => d.code < 2000 || d.code === 5023 || d.code === 5024),
    issues: diagnostics.map(d => {
      const detail = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      return { kind: 'tsconfig-error', file: d.file?.fileName ?? filename,
        ...(d.file && d.start !== undefined ? { line: d.file.getLineAndCharacterOfPosition(d.start).line + 1 } : {}),
        message: format('doctor.tsconfigError', { p0: d.code }, 'es'), detail,
        diagnostic: { message: { code: 'doctor.tsconfigError', params: { p0: d.code } } } };
    }) };
}
