import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const CACHE = path.join(ROOT, 'node_modules', '.cache');

/**
 * Compila la CLI una vez por corrida. Las pruebas la lanzan muchas veces y
 * traducirla en cada una, como hace tsx, tardaba más que la propia prueba.
 */
export default function buildCli(): () => void {
  fs.mkdirSync(CACHE, { recursive: true });
  const folder = fs.mkdtempSync(path.join(CACHE, 'autopsia-cli-'));
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(folder, 'package.json'));
  const compiler = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
  execFileSync(process.execPath, [compiler, '-p', ROOT, '--outDir', path.join(folder, 'dist')], { stdio: 'inherit' });
  process.env.AUTOPSIA_TEST_CLI = path.join(folder, 'dist', 'index.js');
  return () => fs.rmSync(folder, { recursive: true, force: true });
}
