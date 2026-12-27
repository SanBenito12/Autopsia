import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanProject, verifyProject } from '../src/api';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-tests-'));
  write({ 'package.json': JSON.stringify({ dependencies: { hono: '*' } }), 'src/index.ts': '', 'src/services/users.ts': 'export const save = (x: unknown) => x;\n' });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

/** Tipo de aviso y línea de cada hallazgo de un archivo de test. */
function judge(lines: string[], file = 'src/services/users.test.ts'): string[] {
  write({ [file]: lines.join('\n') });
  const outcome = scanProject(root, { detect: true });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.result.violations.filter((v) => v.rule === 'test-quality').map((v) => `${v.line} ${v.diagnostic?.message.code.replace('rule.test', '')}`);
}

describe('test-quality', () => {
  it('señala cada forma de salir en verde sin demostrar nada', () => {
    expect(judge([
      "it('vacío', async () => { await save({}); });",
      "it('siempre', () => { expect(true).toBe(true); });",
      "it('mismo valor', () => { expect(user.name).toBe(user.name); });",
      "it('existe', () => { const r = save(1); expect(r).toBeDefined(); expect(r).not.toBeNull(); });",
      "it.skip('apagado', () => { expect(save(1)).toBe(1); });",
      "it('traga', () => { try { expect(save(1)).toBe(2); } catch (e) { console.log(e); } });",
      "it('quizá', () => { const r = save(1); if (r) { expect(r).toBe(1); } });",
      "it('solo si falla', async () => { try { await save(1); } catch (e) { expect(e).toBe(1); } });",
      'const repo = { find: vi.fn().mockResolvedValue(1) };',
      "it('mock', async () => { const r = await repo.find(); expect(r).toBe(1); });",
      "it.each([1, 2])('tabla %s', (n) => { save(n); });",
      "describe.only('grupo', () => { it('bien', () => { expect(save(1)).toBe(1); }); });",
    ])).toEqual([
      '1 NoAssert', '2 Tautology', '3 Tautology', '4 Weak', '5 Skipped', '6 Swallowed', '7 Conditional', '8 Conditional', '10 AssertsMock', '11 NoAssert', '12 Only',
    ]);
  });

  it('acepta las formas legítimas de comprobar', () => {
    write({ 'src/services/helpers.ts': 'export function sameUser(a: unknown) { expect(a).toEqual({}); }\n' });
    expect(judge([
      "import { sameUser } from './helpers';",
      'const check = (value: unknown) => { expect(value).toBe(1); };',
      "it('helper propio', () => { check(save(1)); });",
      "it('helper importado', () => { sameUser(save({})); });",
      "it('assert de node', () => { assert.equal(save(1), 1); });",
      "it('supertest', async () => { await request(app).get('/').expect(200); });",
      "it('repositorio de prueba', () => { save(1); repository.assertSaved(1); });",
      "it('rechaza', async () => { await expect(save(1)).rejects.toThrow('x'); });",
      "it('sí o no', () => { expect(isValid(1)).toBeTruthy(); expect(result.ok).toBeTruthy(); });",
      "it('pantalla', () => { expect(screen.getByText('hola')).toBeTruthy(); });",
      "it('estado y cuerpo', async () => { expect(res.status).toBe(200); if (res.status === 200) { expect(res.body).toEqual({}); } });",
      "it('dos ramas', () => { if (win) { expect(a).toBe(1); } else { expect(a).toBe(2); } });",
      "it('contado', async () => { expect.assertions(1); try { await save(1); } catch (e) { expect(e).toBe(1); } });",
      "it('debe fallar', async () => { try { await save(1); expect.fail(); } catch (e) { expect(e).toBe(1); } });",
      "it('lanza', () => { if (save(1) !== 1) throw new Error('mal'); });",
      "it('mismo resultado', () => { expect(save(1)).toBe(save(1)); });",
      "it.todo('pendiente');",
      "it.skipIf(isCi)('según el entorno', () => { expect(save(1)).toBe(1); });",
      'const isTest = pattern.test("it");',
    ])).toEqual([]);
  });

  it('distingue sustituir el código probado de simular sus dependencias', () => {
    const body = "it('a', () => { expect(save(1)).toBe(1); });";
    expect(judge(["vi.mock('./users');", "vi.mock('../db/client');", "vi.mock('hono');", body])).toEqual(['1 MockedSubject']);
    expect(judge(["vi.mock('./users', async (original) => ({ ...(await importOriginal()), now: () => 1 }));", body])).toEqual([]);
  });

  it('no cambia la cobertura, admite excepciones y se puede apagar', () => {
    const empty = "it('a', () => { save(1); });";
    expect(judge(['// autopsia-ignore-next-line test-quality -- comprueba que no lanza', empty])).toEqual([]);
    expect(judge([empty], 'tests/e2e/users.spec.ts')).toEqual(['1 NoAssert']);
    const outcome = scanProject(root, { detect: true });
    expect(outcome.ok && outcome.result.totalFiles).toBe(2);
    expect(outcome.ok && outcome.result.analysis?.complete).toBe(true);
    if (!outcome.ok) throw new Error('sin resultado');
    write({ 'autopsia.config.json': JSON.stringify({ ...outcome.config, rules: { 'test-quality': 'off' } }) });
    expect(judge([empty])).toEqual([]);
    fs.rmSync(path.join(root, 'src/services/users.test.ts'));
    write({ 'autopsia.config.json': JSON.stringify({ ...outcome.config, ignore: ['tests'], rules: {} }) });
    expect(judge([empty], 'tests/users.spec.ts')).toEqual([]);
  });

  it('verify no da por buenos unos tests en verde que no comprueban nada', async () => {
    write({
      'package.json': JSON.stringify({ dependencies: { hono: '*' }, scripts: { test: 'node -e 0', lint: 'node -e 0' } }),
      'src/services/users.test.ts': "it('a', () => { save(1); });\n",
    });
    const outcome = scanProject(root, { detect: true });
    if (!outcome.ok) throw new Error('sin resultado');
    write({ 'autopsia.config.json': JSON.stringify({ ...outcome.config, rules: { 'test-quality': 'warning' } }) });
    const hollow = await verifyProject(root);
    expect(hollow.verdict).toBe('incomplete');
    expect(hollow.steps.find((step) => step.id === 'tests')).toMatchObject({ status: 'missing', detail: expect.stringContaining('1 ') });
    write({ 'src/services/users.test.ts': "it('a', () => { expect(save(1)).toBe(1); });\n" });
    expect((await verifyProject(root)).verdict).toBe('passed');
  });
});
