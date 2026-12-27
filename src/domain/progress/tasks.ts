import { Evidence } from './evidence';
import { ProgressCheck } from './types';

interface Task {
  text: string;
  isMarked: boolean;
  files: string[];
}

export interface TaskGroup {
  name: string;
  tasks: Task[];
}

const HEADING = /^#{2,3}\s+(.+?)\s*$/;
const TASK = /^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/;
/** Código fuente que menciona la tarea: `src/screens/Login.tsx` */
const SOURCE_PATH = /(?:(?:\([\w@.-]+\)[\w@.[\]-]*|[\w@.[\]-]+)\/)+[\w@.()[\]-]+\.[cm]?[jt]sx?\b/g;
/** Lo que se genera al compilar no se guarda: que falte no dice nada. */
const GENERATED = /^(dist|build|out|coverage|node_modules|\.\w+)\//;
const MAX_TEXT = 90;

const shorten = (text: string): string => text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;

/** Tareas de un `tasks.md` de SpecKit, o de cualquier lista de casillas, agrupadas por su título. */
export function parseTasks(markdown: string, fallback: string): TaskGroup[] {
  const groups: TaskGroup[] = [{ name: fallback, tasks: [] }];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING.exec(line);
    if (heading) groups.push({ name: heading[1].replace(/[*`]/g, ''), tasks: [] });
    const task = TASK.exec(line);
    if (!task) continue;
    const text = task[2].replace(/[*`]/g, '').trim();
    groups[groups.length - 1].tasks.push({ text: shorten(text), isMarked: task[1] !== ' ', files: (text.match(SOURCE_PATH) ?? []).filter((file) => !GENERATED.test(file)) });
  }
  return groups.filter(({ tasks }) => tasks.length > 0);
}

/** Una casilla marcada no basta: los archivos que nombra deben existir y estar limpios. */
export function judgeTask({ text, isMarked, files }: Task, evidence: Evidence, exists: (file: string) => boolean): ProgressCheck {
  if (!isMarked) return { kind: 'task', target: text, status: 'missing' };
  // `otra-app/src/x.ts`, junto a este proyecto: la tarea solo la menciona
  const own = files.filter((file) => exists(file.split('/')[0]) || !exists(`../${file.split('/')[0]}`));
  const absent = own.find((file) => !evidence.hasFile(file) && !exists(file));
  if (absent) return { kind: 'task', target: text, status: 'broken', reason: { code: 'progress.markedMissing', params: { p0: absent } } };
  const judged = own.map((file) => evidence.judge('task', text, file, 'progress.noFile'));
  return judged.find((check) => check.status !== 'done') ?? { kind: 'task', target: text, status: 'done' };
}
