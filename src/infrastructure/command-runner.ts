import { ChildProcess, spawn } from 'child_process';
import { Command, CommandResult } from '../application/ports';

const isWindows = process.platform === 'win32';
/** Solo se enseñan las últimas líneas: no hace falta guardar toda la salida. */
const MAX_OUTPUT = 20_000;

/** Detiene también lo que lanzó el script, que comparte su grupo de procesos. */
function stop(child: ChildProcess): void {
  if (isWindows || child.pid === undefined) child.kill('SIGKILL');
  else process.kill(-child.pid, 'SIGKILL');
}

/** Ejecuta sin shell (salvo Windows, donde los gestores son .cmd) y con tiempo límite. */
export function runCommand({ program, args }: Command, root: string, timeoutSeconds: number): Promise<CommandResult> {
  const isNode = program === 'node';
  return new Promise((resolve) => {
    const child = spawn(isNode ? process.execPath : program, args, {
      cwd: root,
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: isWindows && !isNode,
      detached: !isWindows,
    });
    let output = '';
    let timedOut = false;
    const collect = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-MAX_OUTPUT); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      stop(child);
    }, timeoutSeconds * 1000);
    const finish = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, timedOut, output });
    };
    child.on('error', (error) => { output += error.message; finish(null); });
    child.on('close', finish);
  });
}
