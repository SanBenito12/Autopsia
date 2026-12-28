import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VerifyOptions, verifyProject, VerifyStep } from '../src/api';
import { installCommand } from '../src/application/verify/packages';
import { openFolder } from '../src/infrastructure/project-folder';

const OK = 'node -e ""';
let root: string;

function write(files: Record<string, string | object>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-environment-'));
  write({ 'src/total.ts': 'export const total = (a: number, b: number): number => a + b;\n', 'src/total.test.ts': "it('suma', () => { expect(total(1, 2)).toBe(3); });\n" });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const manifest = (scripts: Record<string, string>, dependencies: Record<string, string> = {}) => ({ name: 'app', scripts, dependencies });
/** Un script que escribe eso y falla, como lo haría la herramienta de verdad. */
const failing = (name: string, output: string) => ({ [name]: `console.log(${JSON.stringify(output)}); process.exit(1);` });

async function step(id: string, options?: VerifyOptions): Promise<VerifyStep> {
  const found = (await verifyProject(root, options)).steps.find((item) => item.id === id);
  if (!found) throw new Error(`Falta ${id}`);
  return found;
}

describe('lo que falta en el equipo no es culpa del código', () => {
  it('sin el cliente de Prisma generado, los errores de tipos no cuentan y da la orden', async () => {
    write({
      'package.json': manifest({ typecheck: 'node tsc.js' }, { '@prisma/client': '7.0.0', prisma: '7.0.0' }),
      ...failing('tsc.js', "src/db.ts(1,10): error TS2305: Module '\"@prisma/client\"' has no exported member 'PrismaClient'.\nsrc/db.ts(9,3): error TS7006: Parameter 'row' implicitly has an 'any' type."),
      'tsconfig.json': '{}', 'node_modules/prisma/build/index.js': '',
    });
    expect(await step('types')).toMatchObject({ status: 'missing', remedy: { kind: 'prisma', command: { label: 'npx prisma generate', program: 'node' } } });
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    write({ 'package-lock.json': '{}' });
    expect((await step('types')).remedy).toEqual({ kind: 'install', command: { label: 'npm ci', program: 'npm', args: ['ci'] } });
  });

  it.each([
    ['pnpm-lock.yaml', {}, 'pnpm install --frozen-lockfile'],
    ['yarn.lock', {}, 'yarn install --frozen-lockfile'],
    ['yarn.lock', { '.yarnrc.yml': '' }, 'yarn install --immutable'],
    ['bun.lock', {}, 'bun install --frozen-lockfile'],
  ])('con %s y %o instala con «%s», sin tocar el archivo de bloqueo', (lockfile, others, label) => {
    write({ 'package.json': manifest({}), [lockfile]: '', ...others });
    expect(installCommand(openFolder(root)).label).toBe(label);
  });

  it('reconoce el cliente que Prisma deja en una carpeta elegida', async () => {
    write({
      'package.json': manifest({ test: 'node test.js' }), 'prisma/schema.prisma': 'generator client {\n  provider = "prisma-client"\n  output   = "../src/db/client"\n}\n',
      ...failing('test.js', "Error: Cannot find module '../db/client'"),
    });
    expect((await step('tests')).status).toBe('missing');
    write({ 'src/db/client/index.ts': 'export {};\n' });
    expect((await step('tests')).status).toBe('failed');
  });

  it('un paquete declarado sin instalar es del equipo; uno que nadie declara, del proyecto', async () => {
    write({ 'package.json': manifest({ test: 'node test.js' }, { zod: '4.0.0', '@scope/tools': '1.0.0' }), 'package-lock.json': '{}', ...failing('test.js', "Error: Cannot find module '@scope/tools/run'") });
    expect(await step('tests')).toMatchObject({ status: 'missing', detail: 'a package is not installed: @scope/tools', remedy: { command: { label: 'npm ci' } } });
    write(failing('test.js', "Error: Cannot find module 'inventado'"));
    expect((await step('tests')).status).toBe('failed');
  });

  it('una base de datos apagada no hace fallar al código, salvo que además falle una prueba', async () => {
    const down = "Error: connect ECONNREFUSED 127.0.0.1:5432\nError: connect ECONNREFUSED 127.0.0.1:5432\n Tests  2 failed | 4 passed (6)";
    write({ 'package.json': manifest({ test: 'node test.js' }), ...failing('test.js', down) });
    expect(await step('tests')).toMatchObject({ status: 'missing', detail: 'the tests need a database that does not answer: 127.0.0.1:5432' });
    write(failing('test.js', `${down}\nAssertionError: expected 1 to be 2`));
    expect((await step('tests')).status).toBe('failed');
  });

  it('explica por qué el linter o los tests no arrancan con pnpm, y qué cambiar', async () => {
    const noPlugin = 'Oops! Something went wrong! :(\nError: .eslintrc.js:\n\tEnvironment key "jest/globals" is unknown';
    const notTranslated = 'FAIL src/app.test.tsx\n  SyntaxError: Cannot use import statement outside a module\n  at node_modules/.pnpm/ui@1/node_modules/ui/setup.js:16\nTest Suites: 1 failed, 1 total\nTests:       0 total';
    write({ 'package.json': manifest({ lint: 'node lint.js', test: 'node test.js' }), ...failing('lint.js', noPlugin), ...failing('test.js', notTranslated) });
    expect((await step('lint')).detail).toContain('it needs eslint-plugin-jest');
    expect((await step('tests')).detail).toContain('1 test file does not even start');
    write({ 'node_modules/.pnpm/lock.yaml': '' });
    expect((await step('lint')).detail).toContain('nodeLinker: hoisted');
    expect((await step('tests')).detail).toContain('nodeLinker: hoisted');
  });

  it('dice qué gestor de paquetes falta', async () => {
    write({ 'package.json': { ...manifest({ test: OK }), packageManager: 'yarn@4.0.0' } });
    const before = process.env.PATH;
    process.env.PATH = path.join(root, 'nada');
    try {
      const { status, detail } = await step('tests');
      // En Windows el gestor se busca a través de la consola, que lo cuenta con otras palabras
      expect([status, detail.includes('yarn')]).toEqual(['missing', true]);
    } finally {
      process.env.PATH = before;
    }
  });
});

describe('los errores que se enseñan son los primeros, contados', () => {
  it('tipos, lint y tests', async () => {
    const types = Array.from({ length: 30 }, (_, i) => `src/a${i}.ts(1,1): error TS2322: Tipo equivocado ${i}.`).join('\n');
    const lint = '/app/src/total.ts\n  1:1  warning  Falta algo  regla\n  4:9  error  Sobra algo  regla\n\n✖ 2 problems (1 error, 1 warning)\n';
    const tests = 'PASS src/otra.test.ts\nFAIL src/total.test.ts\n  ● total › suma\n\n    expect(received).toBe(expected)\n\n    Expected: 3\n    Received: 4\n\n      at Object.<anonymous> (src/total.test.ts:1:1)\n\nTests:       1 failed, 8 passed, 9 total\nTime: 1 s';
    write({ 'package.json': manifest({ typecheck: 'node tsc.js', lint: 'node lint.js', test: 'node test.js' }), 'tsconfig.json': '{}', ...failing('tsc.js', types), ...failing('lint.js', lint), ...failing('test.js', tests) });
    const { steps } = await verifyProject(root);
    const [typesStep, lintStep, testsStep] = ['types', 'lint', 'tests'].map((id) => steps.find((item) => item.id === id)!);
    expect(typesStep.detail).toMatch(/^30 errors · npm run typecheck/);
    expect(typesStep.output?.split('\n')).toHaveLength(21);
    expect(typesStep.output).toMatch(/^src\/a0\.ts/);
    expect(lintStep.detail).toMatch(/^1 error · /);
    expect(lintStep.output).toBe('/app/src/total.ts\n  4:9  error  Sobra algo  regla');
    expect(testsStep.detail).toMatch(/^1 test fails · /);
    expect(testsStep.output).toBe('FAIL src/total.test.ts\n  ● total › suma\n    expect(received).toBe(expected)\n    Expected: 3\n    Received: 4');
  });
});

describe('qué se ejecuta y cuándo', () => {
  /** Anota cuándo empieza y termina cada script. */
  const logger = "const fs = require('fs'); const [, , name] = process.argv; fs.appendFileSync('orden.txt', name + ' empieza\\n'); setTimeout(() => fs.appendFileSync('orden.txt', name + ' acaba\\n'), 300);\n";
  const order = () => fs.readFileSync(path.join(root, 'orden.txt'), 'utf8').trim().split('\n');

  it('los tests esperan a que terminen tipos y lint, para no fallar por ir despacio', async () => {
    write({ 'log.js': logger, 'tsconfig.json': '{}', 'package.json': manifest({ typecheck: 'node log.js tipos', lint: 'node log.js lint', test: 'node log.js tests' }) });
    await verifyProject(root);
    expect(order().slice(-2)).toEqual(['tests empieza', 'tests acaba']);
  });

  it('corre solo la comprobación pedida y conserva lo que ya se sabía', async () => {
    write({ 'log.js': logger, 'tsconfig.json': '{}', 'package.json': manifest({ typecheck: 'node log.js tipos', lint: 'node log.js lint', test: 'node log.js tests', build: 'node log.js compilar' }) });
    const lint: VerifyStep = { id: 'lint', status: 'failed', detail: 'de antes' };
    const { steps, judgement } = await verifyProject(root, { release: true, only: 'tests', known: [lint] });
    expect(order()).toEqual(['tests empieza', 'tests acaba']);
    expect(Object.fromEntries(steps.map(({ id, status }) => [id, status]))).toMatchObject({ types: 'missing', lint: 'failed', tests: 'passed', build: 'missing' });
    expect(steps.find(({ id }) => id === 'lint')).toEqual(lint);
    expect(judgement?.state).toBe('not-ready');
    await verifyProject(root, { release: true, only: 'build', known: [lint] });
    expect(order().slice(2)).toEqual(['compilar empieza', 'compilar acaba']);
  });

  it('por su cuenta no compila Android, pero sí si se lo piden', async () => {
    write({ 'package.json': manifest({ lint: OK, test: OK }), 'android/gradlew': '#!/bin/sh\nexit 0\n', 'android/gradlew.bat': 'exit /b 0\r\n' });
    fs.chmodSync(path.join(root, 'android/gradlew'), 0o755);
    expect(await step('build', { release: true, isAutomatic: true })).toMatchObject({ status: 'missing', detail: 'building Android takes several minutes: start it when you want' });
    expect((await step('build', { release: true, only: 'build' })).status).toBe('passed');
  });

  it('usa el Vitest o el Jest instalado si el script se quedaría esperando', async () => {
    write({
      'package.json': manifest({ lint: OK, test: 'jest --watch' }),
      'node_modules/jest/bin/jest.js': "console.log('\\u25cf falla'); process.exit(process.argv.includes('--watch') ? 0 : 1);",
    });
    expect(await step('tests')).toMatchObject({ status: 'failed', output: '● falla' });
  });
});
