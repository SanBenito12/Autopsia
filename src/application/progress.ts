import * as path from 'path';
import { draftPlan, isPlan, measureProgress, parseTasks, Plan, ProgressReport, ProjectFacts, TaskGroup } from '../domain/progress';
import { publishedRoutes } from '../domain/rules/contracts';
import { FileNode, Violation } from '../domain/types';
import { t } from '../shared/i18n';
import { formatJson } from './json-format';
import { Ports, ProjectFolder } from './ports';
import { readJson } from './project-files';
import { ScanError, ScanProjectOptions, ScanSuccess, scanProject } from './scan';

export const PLAN_FILE = 'autopsia.plan.json';
const SPECS = 'specs';
const TASKS_FILE = 'tasks.md';

export type ProgressOutcome =
  | { ok: true; report: ProgressReport }
  | { ok: false; reason: 'no-plan' }
  | { ok: false; reason: 'scan'; error: ScanError };

function loadPlan(folder: ProjectFolder): Plan | undefined {
  if (!folder.exists(PLAN_FILE)) return undefined;
  const plan = readJson(folder, PLAN_FILE);
  if (!isPlan(plan)) throw new Error(t('progress.invalidPlan', { p0: PLAN_FILE }));
  return plan;
}

/** `specs/001-login/tasks.md`, tal como los crea SpecKit. */
function loadTasks(folder: ProjectFolder): TaskGroup[] {
  const specs = folder.folders(SPECS).filter((name) => folder.isFile(`${SPECS}/${name}/${TASKS_FILE}`));
  return specs.flatMap((name) => parseTasks(folder.readText(`${SPECS}/${name}/${TASKS_FILE}`), name)
    .map((group) => specs.length > 1 && group.name !== name ? { ...group, name: `${name} · ${group.name}` } : group));
}

/**
 * El backend de otra carpeta se revisa como un proyecto más: una ruta con
 * errores no cuenta como hecha solo porque viva en otro sitio.
 */
function backendFacts(ports: Ports, { result: { root }, config: { backend } }: ScanSuccess): Omit<ProjectFacts, 'backend'> {
  const outcome = backend ? scanProject(ports, path.resolve(root, backend), { detect: true }) : undefined;
  if (!backend || !outcome?.ok) return { graph: [], tests: [], violations: [] };
  const at = (file: string): string => path.join(backend, file);
  const moved = (node: FileNode): FileNode => ({ ...node, path: at(node.path), internalImports: node.internalImports.map(at) });
  return {
    graph: outcome.result.graph.map(moved),
    tests: outcome.tests.map(moved),
    violations: outcome.allViolations.map((violation) => ({ ...violation, file: at(violation.file) })),
  };
}

/** Avance de un proyecto ya escaneado; undefined si nadie ha escrito qué debe tener. */
export function progressOf(ports: Ports, scan: ScanSuccess): ProgressReport | undefined {
  const { result, allViolations, tests } = scan;
  const folder = ports.openFolder(result.root);
  const plan = loadPlan(folder);
  const tasks = loadTasks(folder);
  if (!plan && tasks.length === 0) return undefined;
  const other = backendFacts(ports, scan);
  const facts = { graph: result.graph, tests: [...tests, ...other.tests], backend: other.graph, violations: [...allViolations, ...other.violations] };
  return measureProgress(result.root, facts, { plan, tasks, exists: folder.exists });
}

export function checkProgress(ports: Ports, target: string, options: ScanProjectOptions = {}): ProgressOutcome {
  const outcome = scanProject(ports, target, { detect: true, ...options });
  if (!outcome.ok) return { ok: false, reason: 'scan', error: outcome.error };
  const report = progressOf(ports, outcome);
  return report ? { ok: true, report } : { ok: false, reason: 'no-plan' };
}

/** Rutas que la app pide y el backend no tiene; si se parece a otra, es una errata y no algo por hacer. */
const missingRoutes = (violations: Violation[]): string[] => violations.flatMap(({ diagnostic }) => {
  const isPending = diagnostic?.message.code === 'rule.unknownEndpoint' && diagnostic.detail?.code === 'rule.unknownEndpointHint';
  return isPending ? [String(diagnostic.message.params.p0)] : [];
});

export type InitPlanResult = { status: 'created' | 'exists'; file: string; plan?: Plan } | { status: 'error'; error: ScanError };

/** Escribe un plan de partida con lo que el código ya tiene y lo que ya pide. Nunca pisa uno existente. */
export function initPlan(ports: Ports, target: string, options: ScanProjectOptions = {}): InitPlanResult {
  const folder = ports.openFolder(path.resolve(target));
  const file = path.join(folder.root, PLAN_FILE);
  if (folder.exists(PLAN_FILE)) return { status: 'exists', file };
  const outcome = scanProject(ports, target, { detect: true, ...options });
  if (!outcome.ok) return { status: 'error', error: outcome.error };
  const { result, backend, allViolations } = outcome;
  const routes = publishedRoutes([...result.graph, ...backend]).map(({ method, fullPath }) => `${method} ${fullPath}`);
  const plan = draftPlan(result.graph, [...routes, ...missingRoutes(allViolations)], result.readiness?.flowByFile ?? {});
  folder.writeText(PLAN_FILE, formatJson(folder, plan));
  return { status: 'created', file, plan };
}
