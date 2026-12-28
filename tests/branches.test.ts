import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchState, catchUp, fetchBranches, fileInVersion, fingerprintOf, scanBranch, switchBranch } from '../src/api';

const WHO = ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false'];
const git = (folder: string, ...args: string[]): string => execFileSync('git', [...WHO, ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

let holder: string;
let root: string;
/** Otra persona del equipo, que sube sus cambios al mismo sitio */
let mate: string;

const write = (folder: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
  fs.writeFileSync(path.join(folder, file), text);
};
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8');
const commit = (folder: string, file: string, text: string): void => {
  write(folder, file, text);
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', `Cambia ${file}`);
};

beforeEach(() => {
  holder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-branches-')));
  const server = path.join(holder, 'servidor.git');
  mate = path.join(holder, 'equipo');
  root = path.join(holder, 'mia');
  git(holder, 'init', '-q', '--bare', server);
  git(holder, 'clone', '-q', server, mate);
  git(mate, 'switch', '-q', '-c', 'main');
  write(mate, 'package.json', '{ "name": "tienda" }');
  commit(mate, 'src/total.ts', 'export const total = (a: number): number => a;\n');
  git(mate, 'push', '-q', '-u', 'origin', 'main');
  git(mate, 'switch', '-q', '-c', 'staging');
  // Dos archivos que se importan entre sí: una falla que solo está en esta rama
  write(mate, 'src/loop.ts', "import { check } from './debug';\nexport const loop = (): number => check();\n");
  commit(mate, 'src/debug.ts', "import { loop } from './loop';\nexport const check = (): number => loop();\n");
  git(mate, 'push', '-q', '-u', 'origin', 'staging');
  git(holder, 'clone', '-q', '--branch', 'main', server, root);
});
afterEach(() => { fs.rmSync(holder, { recursive: true, force: true, maxRetries: 3 }); });

const names = () => branchState(root)?.branches.map(({ name, isLocal, isPublished }) => [name, isLocal, isPublished]).sort();

describe('ver las ramas', () => {
  it('junta las de este equipo con las de GitHub y dice dónde estás', () => {
    git(root, 'branch', 'solo-mia');
    expect(branchState(root)).toMatchObject({ current: 'main', uncommitted: 0, ahead: 0, behind: 0, hasRemote: true });
    expect(names()).toEqual([['main', true, true], ['solo-mia', true, false], ['staging', false, true]]);
  });

  it('una carpeta sin Git o sin commits no tiene ramas', () => {
    const plain = path.join(holder, 'suelta');
    fs.mkdirSync(plain);
    expect(branchState(plain)).toBeUndefined();
    git(plain, 'init', '-q');
    expect(branchState(plain)).toBeUndefined();
  });

  it('sin remoto sigue funcionando', () => {
    git(root, 'remote', 'remove', 'origin');
    expect(branchState(root)).toMatchObject({ hasRemote: false, branches: [{ name: 'main' }] });
  });
});

describe('cambiar de rama', () => {
  it('va a una de GitHub, la deja conectada y vuelve', async () => {
    expect(await switchBranch(root, 'staging')).toMatchObject({ current: 'staging', behind: 0 });
    expect(read('src/debug.ts')).toContain('check');
    expect(git(root, 'rev-parse', '--abbrev-ref', 'staging@{upstream}')).toBe('origin/staging');
    expect(await switchBranch(root, 'main')).toMatchObject({ current: 'main' });
    expect(fs.existsSync(path.join(root, 'src/debug.ts'))).toBe(false);
  });

  it('con cambios sin commit no se mueve y no los toca', async () => {
    write(root, 'src/total.ts', 'trabajo a medias');
    await expect(switchBranch(root, 'staging')).rejects.toThrow('1 file has changes without a commit');
    git(root, 'add', '-A');
    await expect(switchBranch(root, 'staging')).rejects.toThrow('without a commit');
    expect([branchState(root)?.current, read('src/total.ts')]).toEqual(['main', 'trabajo a medias']);
  });

  it('un archivo nuevo se queda donde está, y si la otra rama lo pisaría no se cambia', async () => {
    write(root, 'notas.txt', 'mías');
    await switchBranch(root, 'staging');
    expect(read('notas.txt')).toBe('mías');
    await switchBranch(root, 'main');
    write(root, 'src/debug.ts', 'el mío');
    await expect(switchBranch(root, 'staging')).rejects.toThrow('Git could not switch');
    expect([branchState(root)?.current, read('src/debug.ts')]).toEqual(['main', 'el mío']);
  });

  it('solo acepta ramas que existen: nada de opciones ni commits sueltos', async () => {
    for (const name of ['no-existe', '--force', 'HEAD~1', '-']) await expect(switchBranch(root, name)).rejects.toThrow('no longer exists');
  });
});

describe('ponerse al día con GitHub', () => {
  const publish = () => { git(mate, 'switch', '-q', 'main'); commit(mate, 'src/total.ts', 'export const total = (a: number): number => a * 2;\n'); git(mate, 'push', '-q'); };

  it('pregunta sin cambiar nada y trae los commits cuando se le pide', async () => {
    publish();
    expect(branchState(root)?.behind).toBe(0);
    expect(await fetchBranches(root)).toMatchObject({ behind: 1, ahead: 0 });
    expect(read('src/total.ts')).toContain('=> a;');
    expect(await catchUp(root)).toMatchObject({ behind: 0, ahead: 0 });
    expect(read('src/total.ts')).toContain('a * 2');
  });

  it('si las dos ramas avanzaron por su lado, no une nada', async () => {
    publish();
    git(root, 'config', 'user.name', 'Prueba');
    git(root, 'config', 'user.email', 'prueba@example.com');
    commit(root, 'src/mine.ts', 'export {};\n');
    expect(await fetchBranches(root)).toMatchObject({ behind: 1, ahead: 1 });
    const before = git(root, 'rev-parse', 'HEAD');
    await expect(catchUp(root)).rejects.toThrow('different commits');
    expect(git(root, 'rev-parse', 'HEAD')).toBe(before);
  });

  it('con cambios sin commit tampoco', async () => {
    publish();
    await fetchBranches(root);
    write(root, 'package.json', '{}');
    await expect(catchUp(root)).rejects.toThrow('without a commit');
    expect(read('package.json')).toBe('{}');
  });

  it('si GitHub no contesta, lo dice', async () => {
    git(root, 'remote', 'set-url', 'origin', path.join(holder, 'nada.git'));
    await expect(fetchBranches(root)).rejects.toThrow('GitHub could not be reached');
  });
});

describe('revisar una rama sin cambiarse', () => {
  it('encuentra sus problemas y deja la carpeta como estaba', () => {
    write(root, 'src/total.ts', 'export const total = 0; // a medias\n');
    const before = [fingerprintOf(root), git(root, 'status', '--porcelain=v2', '--branch'), git(root, 'count-objects', '-v')];
    const outcome = scanBranch(root, 'staging');
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(outcome.result.violations.map(({ rule }) => rule)).toContain('circular-deps');
    expect(outcome.result).toMatchObject({ root, source: { branch: 'staging', isDirty: false } });
    expect(JSON.stringify(outcome.result)).not.toContain('autopsia-release');
    expect([fingerprintOf(root), git(root, 'status', '--porcelain=v2', '--branch'), git(root, 'count-objects', '-v')]).toEqual(before);
    expect(fileInVersion(root, outcome.commit ?? '', path.join('src', 'debug.ts'))).toContain('check');
  });

  it('mira lo más nuevo: lo de este equipo si ya incluye lo publicado', () => {
    const files = (branch: string): string[] => {
      const outcome = scanBranch(root, branch);
      return outcome.ok ? outcome.result.graph.map((node) => path.basename(node.path)).sort() : [outcome.error.message];
    };
    git(root, 'config', 'user.name', 'Prueba');
    git(root, 'config', 'user.email', 'prueba@example.com');
    commit(root, 'src/mine.ts', 'export {};\n');
    expect(files('main')).toEqual(['mine.ts', 'total.ts']);
    expect(files('no-existe')).toEqual(['The branch “no-existe” no longer exists.']);
  });

  it('solo lee archivos de un commit', () => {
    const { commit: hash } = branchState(root)!;
    expect(fileInVersion(root, hash, 'no-esta.ts')).toBeUndefined();
    expect(fileInVersion(root, '--output=x', 'package.json')).toBeUndefined();
    expect(fileInVersion(root, 'main', 'package.json')).toBeUndefined();
  });
});
