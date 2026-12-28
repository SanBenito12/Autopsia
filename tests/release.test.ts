import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRelease, problemsIn, scanProject, setupCi } from '../src/api';
import { ReleaseReport } from '../src/domain/release';

let holder: string;
let root: string;
/** Un archivo que no existe: Git en Windows no sabe abrir `os.devNull`. */
const NO_CONFIG = path.join(os.tmpdir(), 'autopsia-sin-configuracion-de-git');
const PERSON = { GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com', GIT_CONFIG_GLOBAL: NO_CONFIG, GIT_CONFIG_NOSYSTEM: '1' };

function git(...args: string[]): string {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd: root, encoding: 'utf-8', env: { ...process.env, ...PERSON } });
  if (status !== 0) throw new Error(`git ${args.join(' ')}: ${stdout}${stderr}`);
  return stdout.trim();
}
function commit(title: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  git('add', '-A');
  git('commit', '-qm', title);
}
function report(options = {}): ReleaseReport {
  const outcome = checkRelease(root, options);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.report;
}
const filesOf = (list: { file: string }[]): string[] => list.map(({ file }) => file.replace(/\\/g, '/'));
const steps = (result: ReleaseReport) => result.steps.map(({ code }) => code.slice('release.step.'.length));

const API = (...routes: string[]) => `import { Hono } from 'hono';\nconst app = new Hono();\n${routes.map((route) => `app.get('${route}', (c) => c.text('ok'));\n`).join('')}export default app;\n`;

beforeEach(() => {
  holder = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-branches-'));
  root = path.join(holder, 'app');
  fs.mkdirSync(root);
  git('init', '-q', '-b', 'staging');
  commit('Inicio', { 'package.json': '{ "dependencies": { "hono": "4" } }', 'src/index.ts': API('/bikes', '/old/:id'), 'src/env.ts': 'export const url = process.env.DATABASE_URL;\n' });
  git('switch', '-qc', 'development');
});
afterEach(() => { fs.rmSync(holder, { recursive: true, force: true }); });

describe('de development a producción', () => {
  it('sin diferencias no hay nada que hacer', () => {
    const result = report();
    expect([result.from.name, result.to.name, result.state]).toEqual(['development', 'staging', 'nothing']);
    expect(result.steps).toEqual([]);
  });

  it('dice qué se publicaría, qué variables y migraciones hacen falta y qué rutas desaparecen', () => {
    commit('Renombra la ruta', {
      'src/index.ts': API('/bikes', '/new/:id'),
      'src/pay.ts': "export const key = process.env.PAY_KEY;\nexport const same = process.env.DATABASE_URL;\n",
      '.env.example': 'DATABASE_URL=\nMAIL_FROM=\n',
      'prisma/migrations/1_a/migration.sql': 'CREATE TABLE a (id INT);\n',
    });
    const result = report();
    expect(result.state).toBe('clear');
    expect(result.incoming.map(({ title }) => title)).toEqual(['Renombra la ruta']);
    expect(result.preparation).toEqual({ variables: ['MAIL_FROM', 'PAY_KEY'], migrations: ['prisma/migrations/1_a/migration.sql'], removedRoutes: ['GET /old/:id'] });
    expect(steps(result)).toEqual(['variables', 'routes', 'migrations', 'ready', 'merge']);
  });

  it('solo cuenta los problemas que entrarían, no los que producción ya tiene', () => {
    commit('Con un secreto', { 'src/token.ts': "export const secret = process.env.JWT_SECRET || 'secret';\n" });
    git('switch', '-q', 'staging');
    commit('Otro igual', { 'src/other.ts': "export const other = process.env.JWT_SECRET || 'secret';\n" });
    const result = report();
    expect(result.state).toBe('problems');
    expect(filesOf(result.added)).toEqual(['src/token.ts']);
    expect(steps(result)).toContain('fix');
  });

  it('si producción tiene cambios propios, primero hay que traerlos', () => {
    commit('Trabajo', { 'src/a.ts': 'export const a = 1;\n' });
    git('switch', '-q', 'staging');
    commit('Arreglo urgente', { 'src/fix.ts': 'export const fix = 1;\n' });
    const result = report();
    expect(result.state).toBe('behind');
    expect(result.missing.map(({ title }) => title)).toEqual(['Arreglo urgente']);
    expect(steps(result)).toEqual(['sync', 'syncMerge', 'ready', 'merge']);
    expect(result.steps[0].commands).toEqual(['git switch development', 'git switch -c sync-staging', 'git merge staging']);
  });

  it('avisa del arreglo que falta aunque no haya nada nuevo que publicar', () => {
    git('switch', '-q', 'staging');
    commit('Arreglo urgente', { 'src/fix.ts': 'export const fix = 1;\n' });
    const result = report();
    expect([result.state, result.isBehind]).toEqual(['nothing', true]);
    expect(steps(result)).toEqual(['sync', 'syncMerge']);
  });

  it('las fusiones de otros pull requests no son cambios que falten', () => {
    commit('Trabajo', { 'src/a.ts': 'export const a = 1;\n' });
    git('switch', '-q', 'staging');
    git('merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'development');
    git('switch', '-q', 'development');
    commit('Más trabajo', { 'src/b.ts': 'export const b = 1;\n' });
    const result = report();
    expect([result.state, result.isBehind, result.missing]).toEqual(['clear', false, []]);
  });

  it('enseña cada conflicto con el último cambio de los dos lados', () => {
    commit('Precio nuevo', { 'src/env.ts': 'export const url = 1;\n' });
    git('switch', '-q', 'staging');
    commit('Precio urgente', { 'src/env.ts': 'export const url = 2;\n' });
    git('switch', '-q', 'development');
    const result = report();
    expect(result.state).toBe('conflicts');
    expect(result.conflicts.map(({ file, incoming, existing }) => [file, incoming?.title, existing?.title])).toEqual([['src/env.ts', 'Precio nuevo', 'Precio urgente']]);
    expect(steps(result).slice(0, 2)).toEqual(['sync', 'resolve']);
  });

  it('no cambia nada: ni ramas, ni archivos, ni un solo objeto de Git', () => {
    commit('Uno', { 'src/env.ts': 'export const url = 1;\n' });
    git('switch', '-q', 'staging');
    commit('Dos', { 'src/env.ts': 'export const url = 2;\n' });
    fs.writeFileSync(path.join(root, 'sin-guardar.txt'), 'hola');
    const state = () => [git('for-each-ref'), git('status', '--porcelain'), git('count-objects', '-v'), git('stash', 'list'), fs.readFileSync(path.join(root, '.git/index')).toString('hex')];
    const before = state();
    // Con una carpeta temporal propia: en la del sistema puede haber otra comparación en marcha
    const temporary = path.join(holder, 'temporal');
    fs.mkdirSync(temporary);
    vi.stubEnv('TMPDIR', temporary);
    try {
      report();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(state()).toEqual(before);
    expect(fs.readdirSync(temporary)).toEqual([]);
  });

  it('con GitHub compara lo publicado y recuerda subir lo que falta', () => {
    git('remote', 'add', 'origin', 'git@github.com:equipo/app.git');
    commit('Publicado', { 'src/a.ts': 'export const a = 1;\n' });
    git('update-ref', 'refs/remotes/origin/development', 'development');
    git('update-ref', 'refs/remotes/origin/staging', 'staging');
    commit('Solo en mi equipo', { 'src/b.ts': 'export const b = 1;\n' });
    const result = report();
    expect(result.from.unpushed).toBe(1);
    expect(result.incoming.map(({ title }) => title)).toEqual(['Publicado']);
    expect(steps(result)).toEqual(['fetchNever', 'push', 'ready', 'publish']);
    expect(result.steps.at(-1)).toMatchObject({ commands: ['gh pr create --base staging --head development'], link: 'https://github.com/equipo/app/compare/staging...development?expand=1' });
  });

  it('las ramas se eligen por opción, por configuración o por su nombre habitual', () => {
    git('branch', 'main');
    commit('Trabajo', { 'src/a.ts': 'export const a = 1;\n' });
    const names = (options = {}) => { const { from, to } = report(options); return [from.name, to.name]; };
    expect(names()).toEqual(['development', 'staging']);
    fs.writeFileSync(path.join(root, 'autopsia.config.json'), JSON.stringify({ layers: [], dataAccessModules: [], noDirectDataAccessIn: [], release: { to: 'main' } }));
    expect(names()).toEqual(['development', 'main']);
    expect(names({ to: 'staging' })).toEqual(['development', 'staging']);
    expect(checkRelease(root, { to: 'nada' })).toMatchObject({ ok: false, branches: ['development', 'main', 'staging'] });
    expect(checkRelease(root, { to: 'development' })).toMatchObject({ ok: false });
    expect(checkRelease(holder)).toMatchObject({ ok: false, branches: [] });
  });

  it('un nombre de rama raro no se ejecuta al copiar la orden', () => {
    commit('Trabajo', { 'src/a.ts': 'export const a = 1;\n' });
    git('branch', "x'$(rm)");
    expect(report({ from: "x'$(rm)" }).steps.at(-1)?.commands[1]).toBe("git merge 'x'\\''$(rm)'");
  });
});

describe('en GitHub', () => {
  it('en un pull request solo cuentan los problemas nuevos', () => {
    git('switch', '-q', 'staging');
    commit('Con deuda', { 'src/token.ts': "export const secret = process.env.JWT_SECRET || 'secret';\n" });
    git('switch', '-qc', 'feature');
    commit('Otro más', { 'src/other.ts': "export const other = process.env.JWT_SECRET || 'secret';\n" });
    const outcome = scanProject(root, { detect: true, known: problemsIn(root, 'staging') });
    if (!outcome.ok) throw new Error(outcome.error.message);
    const secrets = (list = outcome.result.violations) => filesOf(list.filter(({ rule }) => rule === 'security'));
    expect(secrets()).toEqual(['src/other.ts']);
    expect(secrets(outcome.result.tolerated)).toEqual(['src/token.ts']);
    expect(problemsIn(root, 'nada')).toBeUndefined();
  });

  it('el workflow usa las ramas y el instalador del proyecto', () => {
    const lines = () => setupCi(root, { dryRun: true }).workflow;
    expect(lines()).toContain('branches: [development, staging]');
    expect(lines()).toContain('run: npm install');
    expect(lines()).not.toContain('cache:');
    fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), '');
    expect(lines()).toMatch(/pnpm\/action-setup@v6\n {8}with:\n {10}version: 10\n[\s\S]*cache: pnpm[\s\S]*pnpm install --frozen-lockfile/);
    fs.writeFileSync(path.join(root, 'package.json'), '{ "packageManager": "pnpm@10.34.9", "engines": { "node": ">=26" } }');
    expect(lines()).not.toContain('version: 10');
    expect(lines()).toContain('node-version: 26');
    fs.rmSync(path.join(root, 'pnpm-lock.yaml'));
    fs.writeFileSync(path.join(root, 'yarn.lock'), '');
    fs.writeFileSync(path.join(root, '.nvmrc'), '22');
    expect(lines()).toMatch(/node-version-file: \.nvmrc[\s\S]*yarn install --frozen-lockfile/);
  });
});
