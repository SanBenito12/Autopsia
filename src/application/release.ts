import * as path from 'path';
import { compareReports } from '../domain/comparison';
import { BranchChoice, BranchVersion, chooseBranches, Conflict, migrationsIn, planRelease, Preparation, ReleaseReport, removedRoutes, variablesIn } from '../domain/release';
import { AutopsiaConfig, ScanResult, Violation } from '../domain/types';
import { publishingFindings } from '../domain/verdict';
import { MessageKey, MessageParams, t } from '../shared/i18n';
import { MergePreview, Ports, Repository } from './ports';
import { ScanOutcome, scanProject } from './scan';

export interface ReleaseOptions extends BranchChoice {
  config?: string;
}

export type ReleaseOutcome =
  | { ok: true; report: ReleaseReport; branches: string[] }
  | { ok: false; error: string; branches: string[] };

const DAY = 24 * 60 * 60 * 1000;

/** La configuración que se está usando ahora, aunque todavía no esté en ninguna rama. */
function configIn(ports: Ports, root: string, name: string): { file?: string; release?: AutopsiaConfig['release'] } {
  const folder = ports.openFolder(root);
  if (!folder.isFile(name)) return {};
  try {
    const { release } = JSON.parse(folder.readText(name)) as AutopsiaConfig;
    return { file: path.resolve(root, name), ...(release && { release }) };
  } catch {
    return {}; // el análisis ya explica qué tiene mal
  }
}

/** Analiza una versión que no es la que está abierta. */
function scanVersion(ports: Ports, project: string, copy: string, config: string | undefined): ScanResult {
  const outcome = scanProject(ports, copy, { detect: true, project, ...(config && { config }) });
  if (!outcome.ok) throw new Error(outcome.error.message.trim());
  return outcome.result;
}

function preparationFor(repository: Repository, before: string, after: string): Omit<Preparation, 'removedRoutes'> {
  const changes = repository.changes(before, after);
  const variables = variablesIn(changes);
  const known = repository.mentions(before, variables);
  return { variables: variables.filter((name) => !known.has(name)), migrations: migrationsIn(changes) };
}

interface Comparison {
  root: string;
  from: BranchVersion;
  to: BranchVersion;
  merged: MergePreview;
  config?: string;
}

/** Lo que se sabe solo con Git, sin analizar el código. */
function historyOf(repository: Repository, { from, to, merged }: Comparison) {
  const conflicts = merged.conflicts.map((file): Conflict => ({
    file, incoming: repository.lastChange(file, from.commit, to.commit), existing: repository.lastChange(file, to.commit, from.commit),
  }));
  return {
    from, to, conflicts,
    isEmpty: conflicts.length === 0 && repository.isSame(merged.tree, to.commit),
    incoming: repository.missing(from.commit, to.commit),
    missing: repository.missing(to.commit, from.commit),
    // Las fusiones de otros PR no cuentan: si unir las ramas da lo que ya tienes, no te falta nada.
    isBehind: conflicts.length > 0 || !repository.isSame(merged.tree, from.commit),
    ...(repository.fetchedAt && { daysSinceFetch: Math.floor((Date.now() - repository.fetchedAt.getTime()) / DAY) }),
    ...(repository.web && { web: repository.web }),
  };
}

const NOTHING_NEW = { added: [], resolved: 0, preparation: { variables: [], migrations: [], removedRoutes: [] } };

/** Analiza producción como está hoy y como quedaría, y devuelve lo que cambia. */
function effectsOf(ports: Ports, repository: Repository, { root, from, to, merged, config }: Comparison) {
  const today = scanVersion(ports, root, repository.snapshot(to.commit), config);
  const tomorrow = scanVersion(ports, root, repository.snapshot(merged.tree, merged.conflicts, from.commit), config);
  const { added, resolved } = compareReports(today, tomorrow);
  // Lo que ya se revisó y se aceptó no es una novedad; un secreto aceptado, sí
  const counted = new Set(publishingFindings(tomorrow));
  const preparation: Preparation = { ...preparationFor(repository, to.commit, merged.tree), removedRoutes: removedRoutes(today.graph, tomorrow.graph) };
  return { added: added.filter((violation) => counted.has(violation)), resolved: resolved.length, preparation };
}

function compareBranches(ports: Ports, repository: Repository, { root, config, ...names }: Required<BranchChoice> & Pick<Comparison, 'root' | 'config'>): ReleaseOutcome {
  const fail = (code: MessageKey, params: MessageParams = {}): ReleaseOutcome => ({ ok: false, error: t(code, params), branches: repository.branches() });
  const [from, to] = [repository.branch(names.from), repository.branch(names.to)];
  if (!from || !to) return fail('release.unknownBranch', { p0: from ? names.to : names.from });
  const merged = repository.merge(to.commit, from.commit);
  if (!merged) return fail('release.cannotMerge');
  const comparison: Comparison = { root, from, to, merged, config };
  const history = historyOf(repository, comparison);
  const report = planRelease({ ...history, ...(history.isEmpty ? NOTHING_NEW : effectsOf(ports, repository, comparison)) });
  return { ok: true, report, branches: repository.branches() };
}

/** Qué pasaría al publicar una rama en otra. Solo lee: no cambia ramas, no fusiona ni sube nada. */
export function checkRelease(ports: Ports, projectPath: string, options: ReleaseOptions = {}): ReleaseOutcome {
  const root = path.resolve(projectPath);
  const repository = ports.openRepository(root);
  if (!repository) return { ok: false, error: t('release.noRepository'), branches: [] };
  try {
    const { file, release } = configIn(ports, root, options.config ?? 'autopsia.config.json');
    const names = repository.branches();
    const { from, to } = chooseBranches(names, repository.current, options, release);
    if (!from || !to || from === to) return { ok: false, error: t(from && from === to ? 'release.sameBranch' : 'release.whichBranches', { p0: from ?? '' }), branches: names };
    return compareBranches(ports, repository, { root, config: file, from, to });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), branches: [] };
  } finally {
    repository.close();
  }
}

export type BranchScan = ScanOutcome & { commit?: string };

/** Analiza otra rama sin cambiarse a ella: se lee de Git en una carpeta temporal. */
export function scanBranch(ports: Ports, projectPath: string, name: string): BranchScan {
  const root = path.resolve(projectPath);
  const repository = ports.openRepository(root);
  const version = repository?.latest(name);
  if (!repository || !version) {
    repository?.close();
    return { ok: false, error: { code: 'missing-path', message: t('branch.unknown', { p0: name }) } };
  }
  try {
    const { file } = configIn(ports, root, 'autopsia.config.json');
    const outcome = scanProject(ports, repository.snapshot(version), { detect: true, project: root, ...(file && { config: file }) });
    if (!outcome.ok) return outcome;
    const source = { branch: name, commit: version.slice(0, 10), isDirty: false };
    return { ...outcome, result: { ...outcome.result, root, source }, commit: version };
  } finally {
    repository.close();
  }
}

/** Problemas que la rama de destino ya tenía: en un pull request solo cuentan los nuevos. */
export function problemsIn(ports: Ports, projectPath: string, branch: string, config = 'autopsia.config.json'): Violation[] | undefined {
  const root = path.resolve(projectPath);
  const repository = ports.openRepository(root);
  if (!repository) return undefined;
  try {
    const version = repository.branch(branch);
    const start = version && repository.commonAncestor(version.commit);
    if (!start) return undefined;
    const { violations, tolerated = [] } = scanVersion(ports, root, repository.snapshot(start), configIn(ports, root, config).file);
    return [...violations, ...tolerated];
  } finally {
    repository.close();
  }
}
