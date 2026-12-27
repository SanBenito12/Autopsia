import { spawnSync } from 'child_process';
import { SourceVersion } from '../domain/types';

/** Salida de git, o undefined si no está instalado, no hay repositorio o el comando falla. */
function git(root: string, ...args: string[]): string | undefined {
  const { status, stdout } = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
  return status === 0 ? stdout.trim() : undefined;
}

/** Rama, commit y si hay algo sin guardar: un veredicto solo vale para esa versión del código. */
export function sourceVersion(root: string): SourceVersion | undefined {
  const commit = git(root, 'rev-parse', '--short=10', 'HEAD');
  if (!commit) return undefined;
  const branch = git(root, 'branch', '--show-current');
  return { ...(branch && { branch }), commit, isDirty: !!git(root, 'status', '--porcelain', '--untracked-files=no', '--', '.') };
}

/** Archivos de la rama actual que todavía no están en la principal, incluidos los que no tienen commit. */
export function changedFiles(root: string): string[] | undefined {
  if (git(root, 'rev-parse', '--is-inside-work-tree') !== 'true') return undefined;
  const base = ['origin/HEAD', 'main', 'master'].map((branch) => git(root, 'merge-base', 'HEAD', branch)).find(Boolean) ?? 'HEAD';
  const edited = git(root, 'diff', '--no-ext-diff', '--name-only', '--relative', '--diff-filter=d', base) ?? '';
  const created = git(root, 'ls-files', '--others', '--exclude-standard') ?? '';
  return [...new Set(`${edited}\n${created}`.split('\n').filter(Boolean))].sort();
}
