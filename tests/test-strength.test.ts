import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkTests } from '../src/application/test-strength';
import { Command, CommandResult, Ports } from '../src/application/ports';
import { analyzer } from '../src/infrastructure/analyzer';
import { runCommand } from '../src/infrastructure/command-runner';
import { changedFiles, sourceVersion } from '../src/infrastructure/git';
import { technologiesOf } from '../src/infrastructure/stack';
import { openFolder } from '../src/infrastructure/project-folder';
import { openSandbox } from '../src/infrastructure/sandbox';
import { applyChange } from '../src/domain/test-strength';

let root: string;
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf-8');
const config = { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] };
const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root });
const copies = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('autopsia-tests-'));

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-fuerza-')));
  write('package.json', JSON.stringify({ name: 'app', scripts: { test: 'node --test' } }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Cada cambio como «texto original → texto nuevo». */
function changesOf(code: string, file = 'src/a.ts'): string[] {
  write(file, code);
  return analyzer.planChanges(root, config).map(({ before, after }) => (after ? `${before} → ${after}` : `sin ${before}`));
}

describe('cambios que se prueban', () => {
  it('quita comprobaciones, invierte condiciones y vacía respuestas', () => {
    expect(changesOf(`export function pay(age: number, vip: boolean) {
      if (age < 18) throw new Error('menor');
      const price = vip ? 5 : 10;
      return { price, total: price * 2 };
    }`)).toEqual([
      "sin if (age < 18) throw new Error('menor');", 'vip → !vip', '{ price, total: price * 2 } → {}', 'price * 2 → price / 2',
    ]);
  });

  it('quita la sesión, la validación y el código de estado de una ruta de Hono', () => {
    expect(changesOf(`app.use('/api/*', requireAuth);
      app.use(logger());
      app.post('/users', requireAdmin, zValidator('json', schema), async (c) => c.json(await save(c.req.valid('json')), 201));
      app.route('/admin', admin);`)).toEqual(['sin requireAuth', 'sin requireAdmin', "sin zValidator('json', schema)", '201 → 200']);
  });

  it('quita filtros y llamadas que guardan algo, pero no los registros', () => {
    expect(changesOf(`export async function run(list: number[]) {
      console.log('hola', list.length === 0);
      await repository.save(list);
      return list.filter((n) => n > 0);
    }`)).toEqual(['sin await repository.save(list);', 'sin .filter((n) => n > 0)', 'n > 0 → n <= 0']);
  });

  it('no toca bucles, entornos, tipos ni textos unidos', () => {
    expect(changesOf(`export type Ok = true;
      export function join(items: string[]) {
        let text = '';
        for (let i = 0; i < items.length; i++) text = text + items[i];
        while (text.length < 3) text += '.';
        if (process.env.NODE_ENV === 'test') return text;
        return text;
      }`)).toEqual([]);
  });

  it('ignora configuración, tests y migraciones, y se limita a los archivos pedidos', () => {
    for (const file of ['drizzle.config.ts', 'src/a.test.ts', 'migrations/1.ts', 'src/b.ts', 'src/c.ts']) write(file, 'export const on = true;');
    expect(analyzer.planChanges(root, config).map((c) => c.file)).toEqual(['src/b.ts', 'src/c.ts']);
    expect(analyzer.planChanges(root, config, ['./src/c.ts']).map((c) => c.file)).toEqual(['src/c.ts']);
  });

  it('cada cambio produce código que se puede ejecutar', () => {
    const code = `export function f(a, b, app) {
      if (!a) return null; else if (a === b && b) { app.save(a); }
      app.use('/x', guard);
      return (a || b) ? [1, a - 1] : { ok: true };
    }`;
    write('src/a.js', code);
    const changes = analyzer.planChanges(root, config);
    expect(changes.length).toBeGreaterThan(8);
    for (const change of changes) {
      const broken = applyChange(code, change).replace('export ', '');
      expect(broken).not.toBe(code.replace('export ', ''));
      expect(() => new Function(broken), broken).not.toThrow();
    }
  });
});

describe('copia desechable', () => {
  it('copia el código, enlaza las dependencias y se borra sin tocar el original', () => {
    write('src/a.ts', 'original');
    write('.env', 'CLAVE=1');
    write('.git/HEAD', 'x');
    write('node_modules/lib/index.js', 'lib');
    write('node_modules/@scope/otra/index.js', 'otra');
    write('node_modules/.vite/cache.json', '{}');
    const sandbox = openSandbox(root);
    const inCopy = (file: string) => path.join(sandbox.root, file);
    fs.writeFileSync(inCopy('src/a.ts'), 'roto');
    fs.writeFileSync(inCopy('node_modules/nuevo.txt'), 'x');
    expect(fs.readFileSync(inCopy('node_modules/lib/index.js'), 'utf-8')).toBe('lib');
    expect(fs.readFileSync(inCopy('node_modules/@scope/otra/index.js'), 'utf-8')).toBe('otra');
    expect(fs.readFileSync(inCopy('.env'), 'utf-8')).toBe('CLAVE=1');
    expect([inCopy('.git'), inCopy('node_modules/.vite')].map((file) => fs.existsSync(file))).toEqual([false, false]);
    sandbox.close();
    expect(fs.existsSync(sandbox.root)).toBe(false);
    expect(read('src/a.ts')).toBe('original');
    expect(fs.readdirSync(path.join(root, 'node_modules')).sort()).toEqual(['.vite', '@scope', 'lib']);
    expect(read('node_modules/lib/index.js')).toBe('lib');
  });

  it('en un monorepo, el paquete vecino enlazado también es la copia', () => {
    write('package.json', JSON.stringify({ workspaces: ['packages/*'] }));
    write('packages/core/index.js', 'original');
    write('packages/api/package.json', '{}');
    fs.mkdirSync(path.join(root, 'node_modules/@mono'), { recursive: true });
    fs.symlinkSync('../../packages/core', path.join(root, 'node_modules/@mono/core'));
    const sandbox = openSandbox(path.join(root, 'packages/api'));
    fs.writeFileSync(path.join(sandbox.root, '../core/index.js'), 'roto');
    expect(fs.readFileSync(path.join(sandbox.root, '../../node_modules/@mono/core/index.js'), 'utf-8')).toBe('roto');
    sandbox.close();
    expect(read('packages/core/index.js')).toBe('original');
  });
});

describe('archivos cambiados según Git', () => {
  it('incluye los editados y los nuevos, no los borrados ni los ignorados', () => {
    write('.gitignore', 'fuera');
    for (const file of ['src/a.ts', 'src/b.ts', 'src/ñu.ts']) write(file, '1');
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-qm', 'uno');
    expect(changedFiles(root)).toEqual([]);
    git('checkout', '-qb', 'rama');
    write('src/a.ts', '2');
    git('commit', '-qam', 'dos');
    write('src/ñu.ts', '2');
    write('src/nuevo.ts', '1');
    write('fuera/x.ts', '1');
    fs.rmSync(path.join(root, 'src/b.ts'));
    expect(changedFiles(root)).toEqual(['src/a.ts', 'src/nuevo.ts', 'src/ñu.ts']);
    expect(changedFiles(path.join(root, 'src'))).toEqual(['a.ts', 'nuevo.ts', 'ñu.ts']);
  });

  it('sin repositorio no inventa nada', () => expect(changedFiles(root)).toBeUndefined());
});

describe('autopsia tests', () => {
  const real: Ports = { openFolder, analyzer, runCommand, openSandbox, changedFiles, sourceVersion, technologiesOf, openRepository: () => undefined };
  /** Responde como lo harían los tests, según el código que haya en la copia. */
  const answering = (answer: (code: string, command: Command) => Partial<CommandResult>): Ports => ({
    ...real,
    runCommand: async (command, folder) => ({ code: 0, timedOut: false, output: '', ...answer(fs.readFileSync(path.join(folder, 'src/a.ts'), 'utf-8'), command) }),
  });
  const CODE = 'export const check = (a: number) => {\n  if (a < 1) throw new Error();\n  return a * 2;\n};\n';

  it('separa lo detectado de lo que nadie nota, sin tocar el proyecto', async () => {
    write('src/a.ts', CODE);
    const before = copies();
    const outcome = await checkTests(answering((code) => ({ code: code.includes('a / 2') ? 1 : 0 })), root, {}, { all: true });
    expect(outcome).toMatchObject({ ok: true, score: { detected: 1, total: 2, percent: 50 }, possible: 2, timedOut: false });
    expect(outcome.ok && outcome.changes.map((c) => [c.line, c.outcome])).toEqual([[2, 'missed'], [3, 'detected']]);
    expect(read('src/a.ts')).toBe(CODE);
    expect(copies()).toEqual(before);
  });

  it('un cambio que no compila no cuenta y un bucle infinito cuenta como detectado', async () => {
    write('src/a.ts', CODE);
    const outcome = await checkTests(answering((code) => {
      if (code.includes('a / 2')) return { code: 1, output: 'src/a.ts:3:1 - error TS2322: no' };
      return code === CODE ? {} : { code: null, timedOut: true };
    }), root, {}, { all: true });
    expect(outcome.ok && outcome.changes.map((c) => c.outcome)).toEqual(['detected', 'invalid']);
    expect(outcome.ok && outcome.score).toEqual({ detected: 1, total: 1, percent: 100 });
  });

  it('no mide nada si los tests ya fallan, y borra la copia', async () => {
    write('src/a.ts', CODE);
    const before = copies();
    const outcome = await checkTests(answering(() => ({ code: 1, output: 'roto de antes' })), root, {}, { all: true });
    expect(outcome).toEqual({ ok: false, reason: 'failing-tests', output: 'roto de antes' });
    expect(copies()).toEqual(before);
  });

  it('explica por qué no puede empezar', async () => {
    const reasonOf = async (options = {}) => { const outcome = await checkTests(real, root, {}, options); return outcome.ok || outcome.reason; };
    expect(await reasonOf()).toBe('no-git');
    expect(await reasonOf({ all: true })).toBe('nothing-to-change');
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git('commit', '-qm', 'uno');
    expect(await reasonOf()).toBe('no-changed-files');
    write('package.json', '{}');
    expect(await reasonOf()).toBe('no-test-script');
  });

  it('se niega a usar una base de datos remota y nunca enseña su contraseña', async () => {
    write('src/a.ts', CODE);
    let runs = 0;
    const ports = answering(() => { runs++; return {}; });
    const databaseOf = async (env = {}) => { const outcome = await checkTests(ports, root, env, { all: true }); return outcome.ok ? 'permitida' : outcome; };
    write('.env', 'DATABASE_URL="postgres://ana:secreto@db.neon.tech:5432/app"');
    const outcome = await databaseOf();
    expect(outcome).toEqual({ ok: false, reason: 'remote-database', database: { name: 'DATABASE_URL', host: 'db.neon.tech' } });
    expect(JSON.stringify(outcome)).not.toContain('secreto');
    expect(runs).toBe(0);
    write('.env.test', 'DATABASE_URL=postgres://ana:x@localhost:5432/test');
    expect(await databaseOf()).toBe('permitida');
    expect(await databaseOf({ DATABASE_URL: 'mongodb+srv://u:p@cluster.mongodb.net/app' })).toMatchObject({ database: { host: 'cluster.mongodb.net' } });
    expect(await databaseOf({ DATABASE_URL: 'postgres://u:p@db:5432/app' })).toBe('permitida');
    expect((await checkTests(ports, root, { DATABASE_URL: 'postgres://u:p@a.neon.tech/app' }, { all: true, allowRemoteDatabase: true })).ok).toBe(true);
  });

  it('con Vitest y Jest pide solo los tests relacionados; con otro script, todos', async () => {
    write('src/a.ts', CODE);
    write('node_modules/vitest/vitest.mjs', '');
    write('node_modules/jest/bin/jest.js', '');
    const commandWith = async (test: string) => {
      write('package.json', JSON.stringify({ scripts: { test } }));
      const seen: Command[] = [];
      await checkTests(answering((_, command) => { seen.push(command); return {}; }), root, {}, { all: true });
      return [seen[0].program, ...seen[0].args.map((arg) => path.basename(arg))].join(' ');
    };
    expect(await commandWith('vitest run --coverage --config vitest.unit.ts')).toBe('node vitest.mjs --config vitest.unit.ts related a.ts --run --bail=1 --coverage.enabled=false');
    expect(await commandWith('NODE_ENV=test jest --ci')).toBe('node jest.js --bail --coverage=false --findRelatedTests a.ts');
    expect(await commandWith('vitest run tests/unit')).toBe('npm run test');
    expect(await commandWith('tsc && vitest run')).toBe('npm run test');
  });

  it('distingue un archivo que ningún test usa', async () => {
    write('src/a.ts', CODE);
    write('src/b.ts', 'export const on = true;');
    write('node_modules/vitest/vitest.mjs', '');
    write('package.json', JSON.stringify({ scripts: { test: 'vitest run' } }));
    const outcome = await checkTests(answering((_, { args }) =>
      args.includes('src/b.ts') && !args.includes('src/a.ts') ? { code: 1, output: 'No test files found, exiting with code 1' } : {}), root, {}, { all: true });
    expect(outcome.ok && outcome.changes.map((c) => `${c.file} ${c.outcome}`)).toEqual(['src/a.ts missed', 'src/a.ts missed', 'src/b.ts untested']);
    expect(outcome.ok && outcome.score.total).toBe(3);
  });

  it('al acabarse el tiempo cuenta lo que dio tiempo a probar', async () => {
    write('src/a.ts', CODE);
    const slow: Ports = { ...answering(() => ({})), runCommand: async () => { await new Promise((done) => setTimeout(done, 600)); return { code: 0, timedOut: false, output: '' }; } };
    const outcome = await checkTests(slow, root, {}, { all: true, timeoutSeconds: 1 });
    expect(outcome).toMatchObject({ ok: true, timedOut: true, score: { total: 1 } });
  });

  it('funciona de verdad con tests reales', async () => {
    write('src/sum.js', 'exports.sum = (a, b) => {\n  if (a < 0) throw new Error();\n  return a - b;\n};\n');
    write('src/sum.test.js', "const test = require('node:test');\nrequire('node:test');\ntest('resta', () => require('node:assert').equal(require('./sum.js').sum(5, 2), 3));\n");
    const outcome = await checkTests(real, root, process.env, { all: true, allowRemoteDatabase: true });
    expect(outcome.ok && outcome.changes.map((c) => `${c.line} ${c.outcome}`)).toEqual(['2 missed', '3 detected']);
  });
});
