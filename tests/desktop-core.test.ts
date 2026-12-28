import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fingerprintOf, isSameCode, titleOf, verifyProject } from '../src/api';
import { en } from '../src/shared/i18n/en';
import { es } from '../src/shared/i18n/es';

/** Lo que la app de escritorio necesita del motor: nombres cortos, huella del código y avance cancelable. */
let root: string;
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const NOTHING = 'node -e ""';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-desktop-'));
  write('src/a.ts', 'export const a = 1;\n');
  write('src/a.test.ts', "it('vale uno', () => { expect(a).toBe(1); });\n");
  write('package.json', JSON.stringify({ name: 'app', scripts: { lint: NOTHING, test: NOTHING } }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('titleOf', () => {
  /** Fragmentos que otras frases usan como relleno: nunca son el código de un problema. */
  const PIECES = new Set(['rule.free', 'rule.import', 'rule.repository']);
  const codes = Object.keys(es).filter((key) => key.startsWith('rule.') && !key.endsWith('Hint') && !PIECES.has(key));

  it('todo problema tiene un nombre corto en los dos idiomas', () => {
    const unnamed = codes.filter((code) => titleOf(code, '', 'es') === '' || titleOf(code, '', 'en') === '');
    expect(unnamed.filter((code) => `${code}Hint` in es || `${code}Hint` in en)).toEqual([]);
  });

  it('un problema desconocido conserva su propio texto', () => {
    expect(titleOf('rule.otraVersion', 'Texto original', 'es')).toBe('Texto original');
  });
});

describe('fingerprintOf', () => {
  it('cambia con el código y con los ajustes, no con las fechas', () => {
    const first = fingerprintOf(root);
    fs.utimesSync(path.join(root, 'src/a.ts'), 1, 1);
    expect(fingerprintOf(root)).toBe(first);
    write('src/a.ts', 'export const a = 2;\n');
    const second = fingerprintOf(root);
    expect(second).not.toBe(first);
    write('tsconfig.json', '{}');
    expect(fingerprintOf(root)).not.toBe(second);
  });

  it('aceptar un aviso se nota, pero el código sigue siendo el mismo', () => {
    const before = fingerprintOf(root);
    write('autopsia-baseline.json', '{ "version": 1, "violations": [] }');
    const accepted = fingerprintOf(root);
    expect(accepted).not.toBe(before);
    expect(isSameCode(before, accepted)).toBe(true);
    write('src/a.ts', 'export const a = 3;\n');
    expect(isSameCode(accepted, fingerprintOf(root))).toBe(false);
    expect(isSameCode('', '')).toBe(false);
  });

  it('distingue mover un archivo de no tocar nada', () => {
    const first = fingerprintOf(root);
    fs.renameSync(path.join(root, 'src/a.ts'), path.join(root, 'src/b.ts'));
    expect(fingerprintOf(root)).not.toBe(first);
  });
});

describe('avance de la comprobación', () => {
  it('avisa al empezar y al terminar cada paso', async () => {
    const started: string[] = [];
    const done: string[] = [];
    await verifyProject(root, { onStep: (id) => started.push(id), onStepDone: ({ id, status }) => done.push(`${id} ${status}`) });
    expect(started).toEqual(expect.arrayContaining(['scan', 'lint', 'tests']));
    expect(done[0]).toMatch(/^scan /);
    expect(done).toEqual(expect.arrayContaining(['lint passed', 'tests passed']));
  });

  it('al cancelar, corta lo que corre y nunca da por bueno el resto', async () => {
    write('package.json', JSON.stringify({ name: 'app', scripts: { lint: NOTHING, test: 'node -e "setInterval(() => {}, 1000)"' } }));
    const controller = new AbortController();
    const started = Date.now();
    const report = await verifyProject(root, { release: true, signal: controller.signal, onStep: (id) => { if (id === 'tests') setTimeout(() => controller.abort(), 500); } });
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(report.verdict).not.toBe('passed');
    expect(report.judgement?.state).not.toBe('ready');
  }, 30_000);
});
