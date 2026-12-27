import { FileNode } from '../types';
import { Evidence, pageOf, ProjectFacts } from './evidence';
import { judgeTask, TaskGroup } from './tasks';
import { GoalProgress, Plan, PlanGoal, ProgressCheck, ProgressReport } from './types';

export { parseTasks } from './tasks';
export type { TaskGroup } from './tasks';
export type { ProjectFacts } from './evidence';
export * from './types';

const isTextList = (value: unknown): boolean => Array.isArray(value) && value.every((item) => typeof item === 'string' && item.trim() !== '');

function isValidGoal(goal: unknown): boolean {
  if (!goal || typeof goal !== 'object') return false;
  const { name, screens, routes, files, tests } = goal as Record<string, unknown>;
  const areLists = [screens, routes, files].every((list) => list === undefined || isTextList(list));
  return typeof name === 'string' && name.trim() !== '' && areLists && (tests === undefined || tests === false || isTextList(tests));
}

/** El plan lo escribe una persona: antes de usarlo se comprueba su forma. */
export function isPlan(value: unknown): value is Plan {
  const goals = value && typeof value === 'object' && 'goals' in value ? value.goals : undefined;
  return Array.isArray(goals) && goals.every(isValidGoal);
}

function judgeGoal({ screens = [], routes = [], files = [], tests }: PlanGoal, evidence: Evidence): ProgressCheck[] {
  const pieces = [
    ...screens.map((name) => ({ kind: 'screen' as const, target: name, file: evidence.screenFile(name), absent: 'progress.noScreen' as const })),
    ...routes.map((name) => ({ kind: 'route' as const, target: name, file: evidence.routeFile(name), absent: 'progress.noRoute' as const })),
    ...files.map((name) => ({ kind: 'file' as const, target: name, file: evidence.hasFile(name) ? name : undefined, absent: 'progress.noFile' as const })),
  ];
  const checks = pieces.map(({ kind, target, file, absent }) => evidence.judge(kind, target, file, absent));
  return tests === false ? checks : [...checks, evidence.judgeTests(tests, pieces.flatMap(({ file }) => file ?? []))];
}

/** Hacia abajo: 99,6 % todavía no es todo. */
const percentOf = (done: number, total: number): number => total === 0 ? 0 : Math.floor((done / total) * 100);

function summarize(name: string, checks: ProgressCheck[]): GoalProgress {
  const done = checks.filter((check) => check.status === 'done').length;
  return { name, done, total: checks.length, percent: percentOf(done, checks.length), checks };
}

export interface Goals {
  plan?: Plan;
  tasks: TaskGroup[];
  /** Para lo que no es código analizado: un .sql o un archivo de configuración. */
  exists: (file: string) => boolean;
}

/** Cuánto está hecho de verdad: cada pieza cuenta solo si el código lo demuestra. */
export function measureProgress(root: string, facts: ProjectFacts, { plan, tasks, exists }: Goals): ProgressReport {
  const evidence = new Evidence(facts);
  const goals = [
    ...(plan?.goals ?? []).map((goal) => summarize(goal.name, judgeGoal(goal, evidence))),
    ...tasks.map((group) => summarize(group.name, group.tasks.map((task) => judgeTask(task, evidence, exists)))),
  ];
  const done = goals.reduce((sum, goal) => sum + goal.done, 0);
  const total = goals.reduce((sum, goal) => sum + goal.total, 0);
  return { schemaVersion: 1, root, done, total, percent: percentOf(done, total), goals };
}

const titleCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).replace(/[-_]/g, ' ');

/** Primera parte de la ruta que dice de qué trata: `/api/v1/orders/:id` → orders. */
const topicOf = (path: string): string => path.split('/').find((part) => part !== '' && !/^(api|v\d+|:.*|\*)$/.test(part)) ?? 'api';

/**
 * Borrador del plan a partir de lo que ya hay. Incluye lo que el código pide y
 * todavía no existe: pantallas a las que se navega y rutas a las que se llama.
 */
export function draftPlan(graph: Pick<FileNode, 'path' | 'screens'>[], routes: string[], flowByFile: Record<string, string>): Plan {
  const goals = new Map<string, { screens: Set<string>; routes: Set<string> }>();
  const goalOf = (name: string) => {
    const goal = goals.get(name) ?? { screens: new Set<string>(), routes: new Set<string>() };
    goals.set(name, goal);
    return goal;
  };
  const flowOf = new Map<string, string>();
  for (const { path, screens } of graph) {
    const page = pageOf(path);
    if (page && !screens?.registered.length) goalOf(flowByFile[path] ?? 'app').screens.add(page);
    for (const { name, file } of screens?.registered ?? []) {
      flowOf.set(name, (file && flowByFile[file]) ?? name.replace(/(Screen|Tab|Stack)$/, '').toLowerCase());
    }
  }
  for (const { name } of graph.flatMap(({ screens }) => screens?.visited ?? [])) {
    if (!flowOf.has(name)) flowOf.set(name, name.replace(/(Screen|Detail|Tab|Stack)$/, '').toLowerCase() || 'app');
  }
  for (const [screen, flow] of flowOf) goalOf(flow).screens.add(screen);
  for (const route of routes) goalOf(topicOf(route.split(' ')[1] ?? '')).routes.add(route);
  return { goals: [...goals].map(([name, goal]) => ({
    name: titleCase(name),
    ...(goal.screens.size > 0 && { screens: [...goal.screens] }),
    ...(goal.routes.size > 0 && { routes: [...goal.routes] }),
  })) };
}

