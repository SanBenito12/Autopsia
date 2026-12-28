import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MergePreview, Repository } from '../application/ports';
import { BranchVersion, CommitSummary, ReleaseChange } from '../domain/release';

const FIELD = '\u001f';
const MAX_OUTPUT = 256 * 1024 * 1024;
/** Nada de avisos de carpetas, descargas a medias ni filtros que hablen con internet. */
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=off', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false'];

interface GitResult {
  status: number | null;
  stdout: string;
}
type Git = (...args: string[]) => GitResult;

function gitIn(root: string, extra: NodeJS.ProcessEnv = {}): Git {
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', ...extra };
  return (...args) => {
    const { status, stdout } = spawnSync('git', [...SAFE, ...args], { cwd: root, encoding: 'utf-8', maxBuffer: MAX_OUTPUT, env });
    return { status, stdout: stdout ?? '' };
  };
}

const lines = ({ status, stdout }: GitResult): string[] => status === 0 ? stdout.split('\n').filter(Boolean) : [];
const text = ({ status, stdout }: GitResult): string | undefined => status === 0 && stdout.trim() ? stdout.trim() : undefined;

/** Remoto del que se publica: `origin`, o el único que haya. */
const remoteOf = (git: Git): string | undefined => { const names = lines(git('remote')); return names.includes('origin') ? 'origin' : names[0]; };

function branchVersion(git: Git, remote: string | undefined, name: string): BranchVersion | undefined {
  const at = (ref: string): string | undefined => text(git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`));
  const local = at(`refs/heads/${name}`);
  const published = remote ? at(`refs/remotes/${remote}/${name}`) : undefined;
  const commit = published ?? local;
  if (!commit) return undefined;
  const count = (range: string): number => Number(text(git('rev-list', '--count', range)) ?? 0);
  const unpushed = local && published ? count(`${published}..${local}`) : 0;
  return { name, commit, isPublished: published !== undefined, unpushed, ...(published && remote && { remote }) };
}

function latestOf(git: Git, remote: string | undefined, name: string): string | undefined {
  const at = (ref: string): string | undefined => text(git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`));
  const local = at(`refs/heads/${name}`);
  const published = remote ? at(`refs/remotes/${remote}/${name}`) : undefined;
  const isLocalNewer = local && published && git('merge-base', '--is-ancestor', published, local).status === 0;
  return isLocalNewer ? local : published ?? local;
}

const toCommit = (line: string): CommitSummary => {
  const [hash, title, date] = line.split(FIELD);
  return { hash, title, date };
};
const FORMAT = `--format=%h${FIELD}%s${FIELD}%cI`;

/** `https://github.com/equipo/proyecto`, también si el remoto usa SSH. */
function webAddress(git: Git, remote: string | undefined): string | undefined {
  const url = remote && text(git('remote', 'get-url', remote));
  const [, repository] = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url ?? '') ?? [];
  return repository ? `https://github.com/${repository}` : undefined;
}

/** Última descarga; en un proyecto recién clonado, el momento en que se clonó. */
function fetchedAt(fetchFile: string, logFile: string): Date | undefined {
  const fetched = fs.statSync(fetchFile, { throwIfNoEntry: false })?.mtime;
  if (fetched || !fs.existsSync(logFile)) return fetched;
  const [, seconds] = /^.* (\d+) [+-]\d{4}\tclone:/.exec(fs.readFileSync(logFile, 'utf-8')) ?? [];
  return seconds ? new Date(Number(seconds) * 1000) : undefined;
}

function changesOf(stdout: string): ReleaseChange[] {
  const changes: ReleaseChange[] = [];
  for (const line of stdout.split('\n')) {
    const [, file] = /^\+\+\+ (?:b\/)?(.+)$/.exec(line) ?? [];
    if (file) changes.push({ file, added: [], isNew: false });
    else if (line.startsWith('+') && !line.startsWith('+++')) changes.at(-1)?.added.push(line.slice(1));
  }
  return changes;
}

/** Enlaza las dependencias instaladas: sin ellas TypeScript no conoce los tipos de nadie. */
function linkModules(project: string, copy: string, folder = '', depth = 0): void {
  const source = path.join(project, folder);
  if (depth > 3 || !fs.existsSync(source)) return;
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const target = path.join(copy, folder, entry.name);
    if (entry.name === 'node_modules') {
      if (fs.existsSync(path.dirname(target)) && !fs.existsSync(target)) fs.symlinkSync(path.join(source, entry.name), target, 'junction');
    } else if (entry.isDirectory() && !entry.name.startsWith('.') && !/^(ios|android|dist|build)$/.test(entry.name)) linkModules(project, copy, path.join(folder, entry.name), depth + 1);
  }
}

interface Workspace {
  project: string;
  /** Dónde está el proyecto dentro del repositorio */
  prefix: string;
  /** Carpeta temporal donde Git escribe lo que necesita */
  holder: string;
  gitWith(extra?: NodeJS.ProcessEnv): Git;
}

function mergeWith(git: Git, into: string, from: string): MergePreview | undefined {
  const { status, stdout } = git('merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', into, from);
  if (status !== 0 && status !== 1) return undefined;
  const [tree, ...files] = stdout.split('\0').filter(Boolean);
  return { tree, conflicts: [...new Set(files)] };
}

/** Deja un archivo en conflicto como está en otra versión, o lo quita si allí no existe. */
function settle(index: Git, file: string, version: string): void {
  const [, mode, hash] = /^(\d+) blob (\w+)\t/.exec(index('ls-tree', version, '--', file).stdout) ?? [];
  if (hash) index('update-index', '--add', '--cacheinfo', `${mode},${hash},${file}`);
  else index('update-index', '--force-remove', '--', file);
}

/** Escribe una versión del proyecto en una carpeta temporal, con un índice de Git propio. */
function exportVersion({ project, prefix, holder, gitWith }: Workspace, version: string, conflicts: string[], resolveWith: string): string {
  const folder = fs.mkdtempSync(path.join(holder, 'version-'));
  const index = gitWith({ GIT_INDEX_FILE: `${folder}.index` });
  index('read-tree', version);
  for (const file of conflicts) settle(index, file, resolveWith);
  index('checkout-index', '--all', '--force', `--prefix=${folder}${path.sep}`);
  const root = path.join(folder, prefix);
  fs.mkdirSync(root, { recursive: true });
  linkModules(project, root);
  return root;
}

function branchNames(git: Git, remote: string | undefined): string[] {
  const refs = lines(git('for-each-ref', '--format=%(refname)', 'refs/heads', ...(remote ? [`refs/remotes/${remote}`] : [])));
  const names = refs.map((ref) => ref.replace(/^refs\/heads\//, '').replace(`refs/remotes/${remote}/`, ''));
  return [...new Set(names)].filter((name) => name !== 'HEAD').sort();
}

const CODE = ['*.ts', '*.tsx', '*.js', '*.mjs', '*.astro', '*.prisma', '*.sql', '*.env*'];

function changesBetween(git: Git, before: string, after: string): ReleaseChange[] {
  const created = new Set(lines(git('diff', '--no-ext-diff', '--name-only', '--no-renames', '--diff-filter=A', before, after)));
  const { stdout } = git('diff', '--no-ext-diff', '--no-color', '--no-renames', '--unified=0', before, after, '--', ...CODE);
  return changesOf(stdout).map((change) => ({ ...change, isNew: created.has(change.file) }));
}

/** Carpeta temporal que desaparece al cerrarla o si el proceso termina antes. */
function temporaryFolder(): { holder: string; close: () => void } {
  const holder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-release-')));
  const close = (): void => {
    process.removeListener('exit', close);
    fs.rmSync(holder, { recursive: true, force: true });
  };
  process.once('exit', close);
  fs.mkdirSync(path.join(holder, 'objects'));
  return { holder, close };
}

/** Sin fusiones ni cambios que la otra rama ya tiene con otro número de commit. */
const OWN_CHANGES = ['--no-merges', '--cherry-pick', '--right-only', FORMAT];

/**
 * Un repositorio de Git leído sin cambiarle nada: ni ramas, ni archivos, ni objetos.
 * Lo que Git necesita escribir para simular una fusión va a una carpeta temporal.
 */
export function openRepository(project: string): Repository | undefined {
  const plain = gitIn(project);
  const pathOf = (name: string): string => text(plain('rev-parse', '--path-format=absolute', '--git-path', name)) ?? '';
  const top = text(plain('rev-parse', '--show-toplevel'));
  if (!top) return undefined;
  const { holder, close } = temporaryFolder();
  const shared = { GIT_OBJECT_DIRECTORY: path.join(holder, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: pathOf('objects') };
  const gitWith = (extra: NodeJS.ProcessEnv = {}): Git => gitIn(top, { ...shared, ...extra });
  const git = gitWith();
  const remote = remoteOf(git);
  const workspace: Workspace = { project, prefix: text(plain('rev-parse', '--show-prefix')) ?? '', holder, gitWith };
  return {
    current: text(git('branch', '--show-current')),
    web: webAddress(git, remote),
    fetchedAt: fetchedAt(pathOf('FETCH_HEAD'), pathOf('logs/HEAD')),
    branches: () => branchNames(git, remote),
    branch: (name) => branchVersion(git, remote, name),
    latest: (name) => latestOf(git, remote, name),
    commonAncestor: (commit) => text(git('merge-base', 'HEAD', commit)),
    missing: (from, to) => lines(git('log', ...OWN_CHANGES, `${to}...${from}`)).map(toCommit),
    lastChange: (file, from, to) => lines(git('log', '--no-merges', '-1', FORMAT, `${to}..${from}`, '--', file)).map(toCommit).at(0),
    merge: (into, from) => mergeWith(git, into, from),
    isSame: (one, other) => git('diff', '--quiet', '--no-ext-diff', one, other).status === 0,
    changes: (before, after) => changesBetween(git, before, after),
    mentions: (version, words) => new Set(words.length === 0 ? [] : lines(git('grep', '--no-color', '-hoIwE', words.join('|'), version))),
    snapshot: (version, conflicts = [], resolveWith = version) => exportVersion(workspace, version, conflicts, resolveWith),
    close,
  };
}
