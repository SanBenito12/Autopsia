import { spawnSync } from 'node:child_process';

/** Ejecuta la CLI compilada en `build-cli.ts`, igual que la recibe quien la instala. */
export function runCli(args: string[], options: { cwd?: string; env?: Record<string, string> } = {}) {
  const cli = process.env.AUTOPSIA_TEST_CLI;
  if (!cli) throw new Error('Falta compilar la CLI: ejecuta las pruebas con vitest');
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, FORCE_COLOR: '0', ...options.env },
  });
}
