import { DiagnosticMessage, MessageKey, MessageParams } from '../shared/i18n';
import { RUN } from '../shared/i18n/command';
import { blocks } from './confidence';
import { publishedRoutes } from './rules/contracts';
import { FileNode, Violation } from './types';

/** Rama tal como se conoce en este equipo. */
export interface BranchVersion {
  name: string;
  commit: string;
  /** Existe en GitHub, según la última descarga */
  isPublished: boolean;
  remote?: string;
  /** Commits locales que todavía no se han subido */
  unpushed: number;
}

export interface CommitSummary {
  hash: string;
  title: string;
  date: string;
}

export interface Conflict {
  file: string;
  /** Último cambio de cada lado: ayuda a decidir con quién hablar o qué conservar */
  incoming?: CommitSummary;
  existing?: CommitSummary;
}

/** Líneas que añadiría una publicación, archivo por archivo. */
export interface ReleaseChange {
  file: string;
  added: string[];
  isNew: boolean;
}

/** Qué hace falta en producción además del código. */
export interface Preparation {
  variables: string[];
  migrations: string[];
  /** Rutas que hoy responden y dejarían de existir: `GET /v1/bikes` */
  removedRoutes: string[];
}

/**
 * `nothing`: no hay nada que publicar. `conflicts`: Git no puede unir las ramas solo.
 * `problems`: entraría algo que falla. `behind`: producción tiene cambios que tu rama no.
 */
export type ReleaseState = 'nothing' | 'conflicts' | 'problems' | 'behind' | 'clear';

export interface ReleaseStep extends DiagnosticMessage {
  /** Órdenes para copiar. Autopsia nunca las ejecuta. */
  commands: string[];
  link?: string;
}

export interface ReleaseEvidence {
  from: BranchVersion;
  to: BranchVersion;
  /** Cambios que se publicarían */
  incoming: CommitSummary[];
  /** Cambios que producción tiene y tu rama no */
  missing: CommitSummary[];
  /** Unir las ramas deja algo distinto de lo que hay en la tuya */
  isBehind: boolean;
  isEmpty: boolean;
  conflicts: Conflict[];
  /** Problemas que aparecerían en producción y hoy no están */
  added: Violation[];
  resolved: number;
  preparation: Preparation;
  /** Días desde la última descarga de GitHub; undefined si nunca se descargó */
  daysSinceFetch?: number;
  web?: string;
}

export interface ReleaseReport extends ReleaseEvidence {
  state: ReleaseState;
  steps: ReleaseStep[];
}

const VARIABLE = /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]{2,})\b|\b(?:env|get|getOrThrow)(?:<[^>()]*>)?\(\s*['"]([A-Z][A-Z0-9_]{2,})['"]/g;
const ENV_EXAMPLE = /(^|\/)\.env[\w.]*\.(example|sample|template|dist)$|(^|\/)\.env\.(example|sample|template)$/;
const ENV_LINE = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*=/;
const TEST_FILE = /(^|\/)(__tests__|tests?|e2e)\/|\.(test|spec)\./;
const MIGRATION = /(^|\/)(migrations?|drizzle)\/.+\.(sql|[cm]?[jt]s)$/;
/** Las pone la plataforma o la herramienta, no quien publica. */
const PROVIDED = /^(NODE_ENV|MODE|DEV|PROD|SSR|BASE_URL|CI|PORT|HOME|PATH|VERCEL_\w+|npm_\w+)$/;

const namesIn = ({ file, added }: ReleaseChange): string[] => ENV_EXAMPLE.test(file)
  ? added.flatMap((line) => ENV_LINE.exec(line)?.[1] ?? [])
  : added.flatMap((line) => [...line.matchAll(VARIABLE)].flatMap(([, direct, asked]) => direct ?? asked ?? []));

/** Variables de entorno que nombran los cambios. Falta descartar las que producción ya usa. */
export const variablesIn = (changes: ReleaseChange[]): string[] =>
  [...new Set(changes.filter(({ file }) => !TEST_FILE.test(file)).flatMap(namesIn))].filter((name) => !PROVIDED.test(name)).sort();

export const migrationsIn = (changes: ReleaseChange[]): string[] =>
  changes.filter(({ file, isNew }) => isNew && MIGRATION.test(file) && !TEST_FILE.test(file)).map(({ file }) => file).sort();

const routeNames = (nodes: FileNode[]): Map<string, string> =>
  new Map(publishedRoutes(nodes).map(({ method, fullPath }) => [`${method} ${fullPath.replace(/:\w+/g, ':')}`, `${method} ${fullPath}`]));

/** Quien ya tiene la app instalada seguirá llamando a las rutas de antes. */
export function removedRoutes(before: FileNode[], after: FileNode[]): string[] {
  const kept = routeNames(after);
  return [...routeNames(before)].filter(([key]) => !kept.has(key)).map(([, name]) => name).sort();
}

function stateOf({ isEmpty, conflicts, added, isBehind }: ReleaseEvidence): ReleaseState {
  if (isEmpty) return 'nothing';
  if (conflicts.length > 0) return 'conflicts';
  if (added.some(blocks)) return 'problems';
  return isBehind ? 'behind' : 'clear';
}

const step = (code: MessageKey, params: MessageParams = {}, commands: string[] = [], link?: string): ReleaseStep => ({ code, params, commands, ...(link && { link }) });
/** El nombre de una rama admite símbolos que la terminal interpretaría. */
const quoted = (name: string): string => /^[\w./-]+$/.test(name) ? name : `'${name.replace(/'/g, "'\\''")}'`;
const refOf = ({ name, remote }: BranchVersion): string => quoted(remote ? `${remote}/${name}` : name);

/** Dirección de GitHub para abrir el pull request de una rama a otra. */
const pullRequest = (web: string | undefined, into: string, head: string): string | undefined =>
  web && `${web}/compare/${encodeURIComponent(into)}...${encodeURIComponent(head)}?expand=1`;

/** Lleva a tu rama lo que solo está en producción, sin tocar ninguna de las dos hasta revisarlo. */
function syncSteps({ from, to, missing, conflicts, isBehind, web }: ReleaseEvidence): ReleaseStep[] {
  if (!isBehind) return [];
  const helper = `sync-${to.name.replace(/[^\w.-]/g, '-')}`;
  const work = quoted(from.name);
  const params = { p0: from.name, p1: to.name, p2: missing.length, p3: conflicts.length };
  return [
    step('release.step.sync', params, [`git switch ${work}`, `git switch -c ${helper}`, `git merge ${refOf(to)}`]),
    ...(conflicts.length > 0 ? [step('release.step.resolve', params, ['git add -A', 'git commit'])] : []),
    from.remote
      ? step('release.step.syncPr', params, [`git push -u ${from.remote} ${helper}`], pullRequest(web, from.name, helper))
      : step('release.step.syncMerge', params, [`git switch ${work}`, `git merge ${helper}`]),
  ];
}

/** Antes de decidir nada: tener lo último de GitHub y que GitHub tenga lo tuyo. */
function refreshSteps({ from, daysSinceFetch }: ReleaseEvidence): ReleaseStep[] {
  const isOld = from.remote !== undefined && (daysSinceFetch === undefined || daysSinceFetch >= 1);
  return [
    ...(isOld ? [daysSinceFetch === undefined ? step('release.step.fetchNever', {}, ['git fetch']) : step('release.step.fetch', { p0: daysSinceFetch }, ['git fetch'])] : []),
    ...(from.unpushed > 0 ? [step('release.step.push', { p0: from.unpushed, p1: from.name }, [`git push ${from.remote ?? 'origin'} ${quoted(from.name)}`])] : []),
  ];
}

function prepareSteps({ to, added, preparation: { variables, migrations, removedRoutes: gone } }: ReleaseEvidence): ReleaseStep[] {
  const blocking = added.filter(blocks).length;
  return [
    ...(blocking > 0 ? [step('release.step.fix', { p0: blocking })] : []),
    ...(variables.length > 0 ? [step('release.step.variables', { p0: to.name, p1: variables.join(', ') })] : []),
    ...(gone.length > 0 ? [step('release.step.routes', { p0: gone.length })] : []),
    ...(migrations.length > 0 ? [step('release.step.migrations', { p0: migrations.length, p1: to.name })] : []),
  ];
}

function publishSteps({ from, to, web }: ReleaseEvidence): ReleaseStep[] {
  const [work, live] = [quoted(from.name), quoted(to.name)];
  const params = { p0: from.name, p1: to.name };
  return [
    step('release.step.ready', params, [`git switch ${work}`, `${RUN} ready`]),
    from.remote
      ? step('release.step.publish', params, [`gh pr create --base ${live} --head ${work}`], pullRequest(web, to.name, from.name))
      : step('release.step.merge', params, [`git switch ${live}`, `git merge ${work}`]),
  ];
}

/** Lo que hay que hacer, en orden, con las órdenes escritas. */
const stepsOf = (evidence: ReleaseEvidence): ReleaseStep[] =>
  [refreshSteps, syncSteps, ...(evidence.isEmpty ? [] : [prepareSteps, publishSteps])].flatMap((part) => part(evidence));

export const planRelease = (evidence: ReleaseEvidence): ReleaseReport => ({ ...evidence, state: stateOf(evidence), steps: stepsOf(evidence) });

/** Donde se trabaja y donde se publica, si nadie lo indica, por orden de preferencia. */
const WORK_BRANCHES = ['development', 'develop', 'dev'];
const LIVE_BRANCHES = ['staging', 'production', 'prod', 'main', 'master'];

export interface BranchChoice {
  from?: string;
  to?: string;
}

/** Ramas que se comparan: lo que se pidió, lo que dice la configuración o los nombres habituales. */
export function chooseBranches(names: string[], current: string | undefined, asked: BranchChoice, configured: BranchChoice = {}): BranchChoice {
  const to = asked.to ?? configured.to ?? LIVE_BRANCHES.find((name) => names.includes(name));
  const isWork = current !== undefined && current !== to && !LIVE_BRANCHES.includes(current);
  const from = asked.from ?? configured.from ?? WORK_BRANCHES.find((name) => names.includes(name) && name !== to) ?? (isWork ? current : undefined);
  return { ...(from && { from }), ...(to && { to }) };
}
