import * as fs from 'fs';
import * as path from 'path';

export interface WatcherOptions {
  root: string;
  ignoredFolders?: string[];
  ignoredFiles?: string[];
  onChange: (changedRelativePath: string, batch: { files: string[]; full: boolean }) => void | Promise<void>;
}

const DEFAULT_IGNORED = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.expo',
  'artifacts',
  '.gemini',
];

const RELEVANT = /\.(?:[cm]?[jt]sx?|json|vue|svelte|astro)$/i;

export function changeQueue(options: WatcherOptions) {
  const ignored = new Set([...DEFAULT_IGNORED, ...(options.ignoredFolders ?? [])]);
  const excluded = new Set(options.ignoredFiles?.map(file => path.resolve(file)));
  const paths = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let busy = false;
  let full = false;
  let closed = false;

  async function flush() {
    timer = undefined;
    if (closed || busy || (!paths.size && !full)) return;
    const batch = { files: [...paths], full };
    paths.clear();
    full = false;
    busy = true;
    try {
      await options.onChange(batch.files.join(', ') || '*', batch);
    } finally {
      busy = false;
      if (!timer && (paths.size || full)) void flush();
    }
  }
  function notify(event: string, name: string | null) {
    const file = name?.replace(/\\/g, '/');
    if (closed || file?.split('/').some(part => ignored.has(part))) return;
    if (file && excluded.has(path.resolve(options.root, file))) return;
    if (file && event === 'change' && !RELEVANT.test(file)) return;
    if (file) paths.add(file);
    full ||= !file || event !== 'change' || /(?:\.json|\.d\.[cm]?ts)$/i.test(file);
    clearTimeout(timer);
    timer = setTimeout(flush, 200);
  }
  return { notify, close() { closed = true; clearTimeout(timer); paths.clear(); } };
}

export function startWatcher(options: WatcherOptions): { close: () => void } {
  const queue = changeQueue(options);
  const watcher = fs.watch(options.root, { recursive: true }, queue.notify);
  return { close() { queue.close(); watcher.close(); } };
}
