import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createScanSession, scanProject, ScanOutcome, saveBaseline } from '../src/api';
import { changeQueue } from '../src/infrastructure/watcher';

let root: string;
const write = (name: string, text: string) => fs.writeFileSync(path.join(root, name), text);
const config = { layers: [{ name: 'all', patterns: ['*'] }], dataAccessModules: [], noDirectDataAccessIn: [] };
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-session-'));
  write('autopsia.config.json', JSON.stringify(config));
  write('tsconfig.json', JSON.stringify({ compilerOptions: { noLib: true, types: [], allowJs: true } }));
  write('types.ts', 'export interface Shape {}');
  write('barrel.ts', "export { Shape } from './types';");
  write('consumer.ts', "import { Shape } from './barrel'; export let data: Shape;");
  write('separate.js', 'export const value = 1;');
});
afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(root, { recursive: true, force: true });
});
function normalize(outcome: ScanOutcome) {
  if (!outcome.ok) throw Error(outcome.error.message);
  outcome.result.scannedAt = '';
  return outcome;
}
function compare(session: ReturnType<typeof createScanSession>, expected: number) {
  const result = normalize(session.scan(root));
  expect(result).toStrictEqual(normalize(scanProject(root)));
  expect(session.disabled).toBe(false);
  expect(session.reused).toBe(expected);
  return result;
}

it('invalidates transitive type consumers and protects the session from callers', () => {
  const session = createScanSession('on');
  const first = compare(session, 0);
  first.result.graph.length = 0;
  compare(session, 4);
  write('types.ts', 'export class Shape {}');
  compare(session, 1);
  write('separate.js', 'export const value = 2;');
  compare(session, 3);
  write('types.ts', "import './consumer'; export class Shape {}");
  const cycle = compare(session, 1);
  saveBaseline(root, cycle.allViolations);
  compare(session, 4);
  session.clear();
  compare(session, 0);
});

it('rebuilds after inventory, platform, global or compiler changes and invalid config', () => {
  const session = createScanSession('on');
  compare(session, 0);
  write('new.ts', 'export const n = 1;');
  compare(session, 0);
  fs.renameSync(path.join(root, 'new.ts'), path.join(root, 'other.ts'));
  compare(session, 0);
  fs.unlinkSync(path.join(root, 'other.ts'));
  compare(session, 0);
  write('package.json', '{"dependencies":{"react-native":"*"}}');
  compare(session, 0);
  write('types.ts', 'interface Shape {}');
  compare(session, 0);
  write('tsconfig.json', '{"compilerOptions":{"types":[],"noLib":true,"strict":true}}');
  compare(session, 0);
  write('autopsia.config.json', '{');
  expect(session.scan(root).ok).toBe(false);
  write('autopsia.config.json', JSON.stringify(config));
  compare(session, 0);
});

it('recomputes duplicates in unchanged files', () => {
  const session = createScanSession('on');
  const body = '() => {' + 'console.log("some sufficiently long repeated statement");'.repeat(5) + '}';
  write('a.ts', 'export const a = ' + body);
  write('b.ts', 'export const b = ' + body);
  expect(JSON.stringify(compare(session, 0))).toContain('duplicate-function');
  write('a.ts', 'export const a = 1;');
  expect(JSON.stringify(compare(session, 5))).not.toContain('duplicate-function');
});

it('supports verification and bypass', () => {
  const session = createScanSession('verify');
  compare(session, 0);
  compare(session, 4);
  const cold = createScanSession('off');
  expect(cold.disabled).toBe(true);
  expect(normalize(cold.scan(root))).toStrictEqual(normalize(scanProject(root)));
});

it('coalesces bursts, serializes changes, handles missing paths and cancels timers', async () => {
  vi.useFakeTimers();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const onChange = vi.fn(() => pending);
  const queue = changeQueue({ root, onChange, ignoredFiles: [path.join(root, 'report.json')] });
  for (const name of ['a.ts', 'a.ts', 'b.mjs', 'dist/out.js', 'report.json']) queue.notify('change', name);
  await vi.advanceTimersByTimeAsync(200);
  expect(onChange).toHaveBeenCalledWith('a.ts, b.mjs', { files: ['a.ts', 'b.mjs'], full: false });
  queue.notify('rename', 'old.ts');
  queue.notify('rename', 'new.ts');
  await vi.advanceTimersByTimeAsync(250);
  expect(onChange).toHaveBeenCalledTimes(1);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(onChange).toHaveBeenLastCalledWith('old.ts, new.ts', { files: ['old.ts', 'new.ts'], full: true });
  queue.notify('change', null);
  await vi.advanceTimersByTimeAsync(200);
  expect(onChange).toHaveBeenLastCalledWith('*', { files: [], full: true });
  queue.notify('change', 'a.ts');
  queue.close();
  await vi.advanceTimersByTimeAsync(200);
  expect(onChange).toHaveBeenCalledTimes(3);
});

it('invalidates type inputs imported from ignored files without watcher hints', () => {
  write('hidden.test.ts', 'export interface Shape {}');
  write('barrel.ts', "export { Shape } from './hidden.test';");
  const session = createScanSession('on');
  compare(session, 0);
  compare(session, 4);
  write('hidden.test.ts', 'export class Shape {}');
  compare(session, 0);
});

it('automatically disables reuse when verification diverges', () => {
  const session = createScanSession('verify');
  compare(session, 0);
  const outcome = session.scan(root, { onScanStart: () => write('autopsia.config.json', '{') });
  expect(outcome.ok).toBe(false);
  expect(session.disabled).toBe(true);
  expect(session.reused).toBe(0);
});
