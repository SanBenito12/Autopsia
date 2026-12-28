import { execFile, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { Branch, BranchState, obstacleToCatchUp, obstacleToSwitch } from '../domain/branches';
import { t } from '../shared/i18n';

/**
 * Lo único de Autopsia que mueve un repositorio, y solo cuando la persona lo
 * pide: cambiar de rama, preguntar a GitHub y traer lo que ya está publicado.
 * Nada de aquí puede perder trabajo: ni se fuerza, ni se une, ni se borra.
 */
const FIELD = '\u001f';
const MAX_OUTPUT = 64 * 1024 * 1024;
const NETWORK_TIMEOUT_MS = 120_000;
/** Sin terminal nadie podría contestar a una contraseña: se quedaría esperando. */
const ENV = { GIT_TERMINAL_PROMPT: '0' };

function read(root: string, ...args: string[]): string | undefined {
  const env = { ...process.env, ...ENV, GIT_OPTIONAL_LOCKS: '0' };
  const { status, stdout } = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf-8', maxBuffer: MAX_OUTPUT, env });
  return status === 0 ? stdout : undefined;
}

const linesOf = (text: string | undefined): string[] => (text ?? '').split('\n').filter(Boolean);

/** Con la configuración de la persona: sus credenciales, sus filtros y sus hooks. Devuelve la explicación de Git si falla. */
function change(root: string, ...args: string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    const options = { cwd: root, encoding: 'utf-8' as const, maxBuffer: MAX_OUTPUT, timeout: NETWORK_TIMEOUT_MS, env: { ...process.env, ...ENV } };
    execFile('git', args, options, (error, _stdout, stderr) => {
      if (!error) return resolve(undefined);
      const explained = linesOf(stderr).filter((line) => /^(fatal|error):/.test(line)).map((line) => line.replace(/^(fatal|error): /, ''));
      return resolve(explained[0] ?? linesOf(stderr).at(-1) ?? error.message);
    }).stdin?.end();
  });
}

const remoteOf = (root: string): string | undefined => {
  const names = linesOf(read(root, 'remote'));
  return names.includes('origin') ? 'origin' : names[0];
};

/** Las de este equipo y las de GitHub en una sola lista, de la más reciente a la más antigua. */
function branchesOf(root: string, remote: string | undefined): Branch[] {
  const format = `--format=%(refname)${FIELD}%(committerdate:iso-strict)${FIELD}%(contents:subject)`;
  const published = `refs/remotes/${remote}/`;
  const found = new Map<string, Branch>();
  for (const line of linesOf(read(root, 'for-each-ref', '--sort=-committerdate', format, 'refs/heads', ...(remote ? [published] : [])))) {
    const [ref, date, title] = line.split(FIELD);
    const isLocal = ref.startsWith('refs/heads/');
    const name = ref.slice(isLocal ? 'refs/heads/'.length : published.length);
    if (name === 'HEAD') continue;
    const known = found.get(name) ?? { name, date, title, isLocal: false, isPublished: false };
    found.set(name, { ...known, isLocal: known.isLocal || isLocal, isPublished: known.isPublished || !isLocal });
  }
  return [...found.values()];
}

function fetchedAt(root: string): string | undefined {
  const file = read(root, 'rev-parse', '--git-path', 'FETCH_HEAD')?.trim();
  return file && fs.statSync(path.resolve(root, file), { throwIfNoEntry: false })?.mtime.toISOString();
}

/** undefined si la carpeta no usa Git o todavía no tiene ningún commit. */
export function branchState(root: string): BranchState | undefined {
  const status = linesOf(read(root, 'status', '--porcelain=v2', '--branch', '--untracked-files=no'));
  const header = (name: string): string | undefined => status.find((line) => line.startsWith(`# branch.${name} `))?.slice(`# branch.${name} `.length);
  const commit = header('oid');
  if (!commit || commit === '(initial)') return undefined;
  const [, ahead = '0', behind = '0'] = /^\+(\d+) -(\d+)$/.exec(header('ab') ?? '') ?? [];
  const current = header('head');
  const remote = remoteOf(root);
  const fetched = fetchedAt(root);
  return {
    ...(current && current !== '(detached)' && { current }),
    commit: commit.slice(0, 10), uncommitted: status.filter((line) => !line.startsWith('#')).length,
    ahead: Number(ahead), behind: Number(behind), hasRemote: remote !== undefined, ...(fetched && { fetchedAt: fetched }),
    branches: branchesOf(root, remote),
  };
}

function stateOrFail(root: string): BranchState {
  const state = branchState(root);
  if (!state) throw new Error(t('release.noRepository'));
  return state;
}

function stopIf(obstacle: ReturnType<typeof obstacleToCatchUp>, { uncommitted }: BranchState): void {
  if (obstacle) throw new Error(t(`branch.${obstacle}`, { p0: uncommitted }));
}

/** Cambia la carpeta de rama. Con cambios sin commit no se mueve: podrían acabar en la rama equivocada. */
export async function switchBranch(root: string, name: string): Promise<BranchState> {
  const state = stateOrFail(root);
  const branch = state.branches.find((candidate) => candidate.name === name);
  if (!branch) throw new Error(t('branch.unknown', { p0: name }));
  if (state.current === name) return state;
  stopIf(obstacleToSwitch(state), state);
  const failure = branch.isLocal
    ? await change(root, 'switch', '--no-guess', name)
    : await change(root, 'switch', '--create', name, '--track', `${remoteOf(root)}/${name}`);
  if (failure) throw new Error(t('branch.notSwitched', { p0: name, p1: failure }));
  return stateOrFail(root);
}

/** Pregunta a GitHub qué hay de nuevo. No cambia tus archivos ni tus ramas. */
export async function fetchBranches(root: string): Promise<BranchState> {
  const remote = remoteOf(root);
  const failure = remote && await change(root, 'fetch', '--no-tags', remote);
  if (failure) throw new Error(t('branch.notFetched', { p0: failure }));
  return stateOrFail(root);
}

/** Trae a tu rama los commits de GitHub, solo si no hay nada que unir. */
export async function catchUp(root: string): Promise<BranchState> {
  const state = stateOrFail(root);
  if (state.behind === 0) return state;
  stopIf(obstacleToCatchUp(state), state);
  const failure = await change(root, 'merge', '--ff-only', '@{upstream}');
  if (failure) throw new Error(t('branch.notUpdated', { p0: failure }));
  return stateOrFail(root);
}

/** Un archivo del proyecto como está en un commit; undefined si allí no existe. */
export const fileInVersion = (root: string, commit: string, file: string): string | undefined =>
  /^[0-9a-f]{7,64}$/.test(commit) ? read(root, 'show', `${commit}:./${file.replace(/\\/g, '/')}`) : undefined;
