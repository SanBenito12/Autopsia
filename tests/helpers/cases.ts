import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect } from 'vitest';
import { scanProject } from '../../src/api';

/** Un proyecto de prueba por caso: la versión mala debe avisar y las correctas deben callar. */
let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-silent-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const tsconfig = { compilerOptions: { strict: true, jsx: 'react-jsx', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, experimentalDecorators: true, types: [] } };

export function write(files: Record<string, string | object>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
}

export function found(code: string): string[] {
  const outcome = scanProject(root, { detect: true });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.result.violations.filter((violation) => violation.diagnostic?.message.code === `rule.${code}`)
    .map(({ file, line, confidence }) => `${file.replace(/\\/g, '/')}:${line} ${confidence}`);
}

export interface Case { code: string; certainty: string; head?: string; bad: string; good: string[] }

/** Escribe la cabecera en una línea y el caso en la segunda, así el aviso siempre cae en la 2. */
export function check(file: string, dependencies: string[], { code, certainty, head = '', bad, good }: Case): void {
  const project = { 'package.json': { dependencies: Object.fromEntries(dependencies.map((name) => [name, '*'])) }, 'tsconfig.json': tsconfig };
  write({ ...project, [file]: `${head}\n${bad}\n` });
  expect(found(code), bad).toEqual([`${file}:2 ${certainty}`]);
  for (const text of good) {
    write({ [file]: `${head}\n${text}\n` });
    expect(found(code), text).toEqual([]);
  }
}
