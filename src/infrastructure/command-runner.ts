import { ChildProcess, spawn } from 'child_process';
import * as path from 'path';
import { Command, CommandResult } from '../application/ports';

const isWindows = process.platform === 'win32';
/** Los colores ocupan mucho: con menos, se perdería el principio, que es donde se nombra el archivo. */
const MAX_OUTPUT = 1_000_000;

/** Detiene también lo que lanzó el script: su grupo de procesos o, en Windows, su árbol. */
function stop(child: ChildProcess): void {
  if (child.pid === undefined) child.kill('SIGKILL');
  else if (isWindows) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      .on('error', () => child.kill('SIGKILL'));
  } else process.kill(-child.pid, 'SIGKILL');
}

const INTERRUPTIONS = { SIGINT: 130, SIGTERM: 143 } as const;

/** Los scripts corren en su propio grupo: sin esto, Ctrl+C los dejaría vivos. */
function stopWithParent(child: ChildProcess): () => void {
  const handlers = Object.entries(INTERRUPTIONS).map(([signal, code]) => {
    const handler = () => {
      stop(child);
      process.exit(code);
    };
    process.once(signal, handler);
    return { signal, handler };
  });
  return () => handlers.forEach(({ signal, handler }) => process.removeListener(signal, handler));
}

/** El ejecutable de un solo archivo y la app de escritorio no son Node: usan el que esté instalado. */
const NODE = process.versions.bun || process.versions.electron ? 'node' : process.execPath;

/** pnpm instala lo que cree que falta antes de correr un script: comprobar un proyecto no debe tocar sus paquetes. */
const QUIET_ENV = {
  CI: 'true', NO_COLOR: '1', FORCE_COLOR: '0',
  npm_config_verify_deps_before_run: 'false', pnpm_config_verify_deps_before_run: 'false',
};

/** Colores y movimientos del cursor que algunas herramientas escriben aunque se les pida que no. */
// eslint-disable-next-line no-control-regex
const ESCAPES = /\u001b\[[0-9;?]*[A-Za-z]/g;

/** Ejecuta sin shell (salvo Windows, donde los gestores son .cmd) y con tiempo límite. */
export function runCommand({ program, args, folder = '' }: Command, root: string, timeoutSeconds: number, signal?: AbortSignal): Promise<CommandResult> {
  const isNode = program === 'node';
  return new Promise((resolve) => {
    const child = spawn(isNode ? NODE : program, args, {
      cwd: path.join(root, folder),
      env: { ...process.env, ...QUIET_ENV },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: isWindows && !isNode,
      detached: !isWindows,
    });
    const release = stopWithParent(child);
    let output = '';
    let timedOut = false;
    const collect = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-MAX_OUTPUT); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      stop(child);
    }, timeoutSeconds * 1000);
    const cancel = () => stop(child);
    signal?.addEventListener('abort', cancel);
    const finish = (code: number | null) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      release();
      resolve({ code, timedOut, output: output.replace(ESCAPES, '') });
    };
    child.on('error', (error) => { output += error.message; finish(null); });
    child.on('close', finish);
  });
}
