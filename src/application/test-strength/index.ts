import * as path from 'path';
import { applyChange, CodeChange, ChangeOutcome, inReadingOrder, pickChanges, Score, scoreOf, TestedChange } from '../../domain/test-strength';
import { AutopsiaConfig } from '../../domain/types';
import { CommandResult, Ports, ProjectFolder, Sandbox } from '../ports';
import { readJson, resolveConfigPath } from '../project-files';
import { findTestScript } from '../verify/commands';
import { Environment, findRemoteDatabase, RemoteDatabase } from './remote-database';
import { createTestRunner, TestRunner } from './test-command';

/**
 * `autopsia tests` — rompe el código a propósito en una copia, un cambio cada
 * vez, y mira si algún test se entera. Los archivos del proyecto no se tocan.
 */
export interface TestStrengthOptions {
  config?: string;
  /** Archivos concretos; sin ellos, los que cambiaron según Git. */
  files?: string[];
  all?: boolean;
  max?: number;
  /** Tiempo máximo en total; al agotarse se informa de lo que dio tiempo a probar. */
  timeoutSeconds?: number;
  allowRemoteDatabase?: boolean;
  onProgress?: (progress: Progress) => void;
}

export interface Progress {
  done: number;
  total: number;
  /** Segundos que tardan los tests sin ningún cambio. */
  seconds: number;
}

export type Obstacle = 'no-test-script' | 'no-git' | 'no-changed-files' | 'nothing-to-change' | 'remote-database' | 'failing-tests' | 'slow-tests';

interface Blocked {
  ok: false;
  reason: Obstacle;
  database?: RemoteDatabase;
  output?: string;
}

export interface TestStrengthReport {
  ok: true;
  schemaVersion: 1;
  root: string;
  score: Score;
  /** Cambios posibles, aunque solo se prueben unos cuantos. */
  possible: number;
  /** true si se acabó el tiempo antes de probar los elegidos. */
  timedOut: boolean;
  changes: TestedChange[];
}

export type TestStrengthOutcome = TestStrengthReport | Blocked;

const DEFAULT_MAX = 30;
const DEFAULT_TIMEOUT_SECONDS = 600;
const OUTPUT_LINES = 20;
const NO_TESTS = /no test(s| files) found/i;
/** El cambio rompió los tipos, no el comportamiento: que falle no dice nada de los tests. */
const NOT_COMPILED = /error TS\d+|Transform failed/;

const blocked = (reason: Obstacle, details: Omit<Blocked, 'ok' | 'reason'> = {}): Blocked => ({ ok: false, reason, ...details });

function loadConfig(folder: ProjectFolder, config?: string): AutopsiaConfig {
  const file = resolveConfigPath(folder, config);
  if (folder.exists(file)) return readJson(folder, file) as AutopsiaConfig;
  return { layers: [], dataAccessModules: [], noDirectDataAccessIn: [] };
}

const lastLines = (output: string): string => output.trimEnd().split('\n').slice(-OUTPUT_LINES).join('\n');

function outcomeOf({ code, output }: CommandResult): ChangeOutcome {
  if (code === 0) return 'missed';
  return NOT_COMPILED.test(output) ? 'invalid' : 'detected';
}

interface Trial {
  ports: Ports;
  folder: ProjectFolder;
  runner: TestRunner;
  /** Momento en que se acaba el tiempo. */
  deadline: number;
  onProgress?: (progress: Progress) => void;
}

const secondsUntil = (moment: number): number => Math.ceil((moment - Date.now()) / 1000);

/** Un cambio puede crear un bucle infinito: se corta mucho antes que el límite total, y cuenta como detectado. */
const limitFor = (seconds: number): number => Math.ceil(seconds * 3) + 15;

const hasNoTests = ({ runner }: Trial, { output }: CommandResult): boolean => runner.isFocused && NO_TESTS.test(output);

async function tryChange(trial: Trial, change: CodeChange, seconds: number): Promise<ChangeOutcome> {
  const { ports, folder, runner } = trial;
  const original = folder.readText(change.file);
  folder.writeText(change.file, applyChange(original, change));
  try {
    const result = await ports.runCommand(runner.commandFor([change.file]), folder.root, limitFor(seconds));
    return hasNoTests(trial, result) ? 'untested' : outcomeOf(result);
  } finally {
    folder.writeText(change.file, original);
  }
}

/** Sin cambios los tests deben pasar; si no, no hay con qué comparar. */
async function tryAll(trial: Trial, changes: CodeChange[]): Promise<TestedChange[] | Blocked> {
  const started = Date.now();
  const files = [...new Set(changes.map(({ file }) => file))];
  const clean = await trial.ports.runCommand(trial.runner.commandFor(files), trial.folder.root, secondsUntil(trial.deadline));
  if (clean.timedOut) return blocked('slow-tests');
  const untested = new Set(hasNoTests(trial, clean) ? files : []);
  if (clean.code !== 0 && untested.size === 0) return blocked('failing-tests', { output: lastLines(clean.output) });

  const seconds = (Date.now() - started) / 1000;
  const tested: TestedChange[] = [];
  for (const change of changes) {
    if (Date.now() > trial.deadline) break;
    trial.onProgress?.({ done: tested.length, total: changes.length, seconds });
    const outcome = untested.has(change.file) ? 'untested' : await tryChange(trial, change, seconds);
    if (outcome === 'untested') untested.add(change.file);
    tested.push({ ...change, outcome });
  }
  return tested;
}

function filesToChange(ports: Ports, root: string, { all, files }: TestStrengthOptions): string[] | undefined | Blocked {
  if (all) return undefined;
  if (files && files.length > 0) return files;
  const changed = ports.changedFiles(root);
  if (!changed) return blocked('no-git');
  return changed.length > 0 ? changed : blocked('no-changed-files');
}

const isBlocked = (value: unknown): value is Blocked => typeof value === 'object' && value !== null && 'ok' in value && value.ok === false;

export async function checkTests(ports: Ports, target: string, env: Environment, options: TestStrengthOptions = {}): Promise<TestStrengthOutcome> {
  const root = path.resolve(target);
  const project = ports.openFolder(root);
  const script = findTestScript(project);
  if (!script) return blocked('no-test-script');
  const database = options.allowRemoteDatabase ? undefined : findRemoteDatabase(project, env);
  if (database) return blocked('remote-database', { database });
  const files = filesToChange(ports, root, options);
  if (isBlocked(files)) return files;
  const possible = ports.analyzer.planChanges(root, loadConfig(project, options.config), files);
  if (possible.length === 0) return blocked('nothing-to-change');

  const sandbox: Sandbox = ports.openSandbox(root);
  try {
    const folder = ports.openFolder(sandbox.root);
    const deadline = Date.now() + (options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1000;
    const chosen = pickChanges(possible, options.max ?? DEFAULT_MAX);
    const changes = await tryAll({ ports, folder, runner: createTestRunner(folder, script), deadline, onProgress: options.onProgress }, chosen);
    if (isBlocked(changes)) return changes;
    return {
      ok: true, schemaVersion: 1, root, score: scoreOf(changes), possible: possible.length,
      timedOut: changes.length < chosen.length, changes: inReadingOrder(changes),
    };
  } finally {
    sandbox.close();
  }
}
