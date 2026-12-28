import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

type Files = Record<string, string | object>;

/** Nadie firma ni se conecta: Git solo ve estos datos inventados. */
const GIT = ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main'];

export function write(root: string, files: Files): string {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return root;
}

export const git = (root: string, ...args: string[]): string => execFileSync('git', [...GIT, ...args], { cwd: root, encoding: 'utf8' });

export function commit(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
}

const OK = 'node -e ""';

const HEALTHY: Files = {
  'package.json': { name: 'tienda', private: true, type: 'module', scripts: { typecheck: OK, lint: OK, test: 'node --test src/total.test.ts', build: OK }, dependencies: { hono: '^4.0.0' } },
  'tsconfig.json': { compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, allowImportingTsExtensions: true, skipLibCheck: true }, include: ['src'], exclude: ['**/*.test.ts'] },
  'src/total.ts': 'export const total = (prices: number[]): number => prices.reduce((sum, price) => sum + price, 0);\n',
  'src/main.ts': "import { total } from './total.ts';\n\nconsole.info(total([1, 2, 3]));\n",
  'src/total.test.ts': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { total } from './total.ts';\n\ntest('suma los precios', () => {\n  assert.equal(total([10, 5]), 15);\n});\n",
};

const config = { layers: [
  { name: 'domain', patterns: ['src/domain/*'], allowedDependencies: [] },
  { name: 'data', patterns: ['src/data/*'], allowedDependencies: ['domain'] },
], dataAccessModules: [], noDirectDataAccessIn: [] };

/** Todo pasa: el único proyecto del que se puede decir «Listo». */
export function healthy(folder: string): string {
  const root = write(path.join(folder, 'tienda'), HEALTHY);
  git(root, 'init', '-q');
  commit(root, 'Primera versión');
  return root;
}

/** Todo pasa, pero hay dos promesas iguales que nadie espera: alguien tiene que mirarlas. Sus tests apuntan en `../veces` cada vez que corren y, si se pide, esperan a `../sigue`. */
export function doubtful(folder: string, { isSlow = false } = {}): string {
  const waiting = isSlow ? "; const wait = setInterval(() => { if (fs.existsSync('../sigue')) clearInterval(wait); }, 50)" : '';
  const root = write(path.join(folder, 'dudoso'), HEALTHY);
  write(root, {
    'package.json': { ...(HEALTHY['package.json'] as object), scripts: { typecheck: OK, lint: OK, test: `node -e "const fs = require('node:fs'); fs.appendFileSync('../veces', 'x')${waiting}"`, build: OK } },
    'src/main.ts': "import { total } from './total.ts';\n\nconst save = async (value: number): Promise<void> => { await fetch('/api/total', { method: 'POST', body: String(value) }); };\n\nexport function first(): void {\n  save(total([1]));\n}\n\nexport function second(): void {\n  save(total([2]));\n}\n\nfirst();\nsecond();\n",
  });
  git(root, 'init', '-q');
  commit(root, 'Primera versión');
  return root;
}

/** Con fallas puestas a propósito: una que impide publicar y varias que pueden esperar. */
export function faulty(folder: string): string {
  return write(path.join(folder, 'averiado'), {
    'package.json': { name: 'averiado', private: true },
    'tsconfig.json': { compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true }, include: ['src'] },
    'autopsia.config.json': config,
    'src/domain/price.ts': "import { rows } from '../data/rows';\n\nexport const first = () => rows[0];\nexport const last = () => rows[1];\n",
    'src/data/rows.ts': 'export const rows = [1, 2];\nexport const unused = 3;\n',
    'src/main.ts': "import { first } from './domain/price';\n\nconsole.info(first());\n",
  });
}

export const empty = (folder: string): string => write(path.join(folder, 'vacio'), { 'README.md': '# Nada\n' });

export const misconfigured = (folder: string): string =>
  write(path.join(folder, 'mal-configurado'), { ...HEALTHY, 'autopsia.config.json': { layers: 'todas' } });

/** Dos ramas que se separaron: `staging` tiene un arreglo que `development` no. */
export function branched(folder: string): string {
  const root = write(path.join(folder, 'ramas'), HEALTHY);
  git(root, 'init', '-q');
  commit(root, 'Primera versión');
  git(root, 'branch', 'staging');
  git(root, 'switch', '-q', '-c', 'development');
  write(root, { 'src/discount.ts': 'export const discount = (price: number): number => price * 0.9;\nexport const unused = 0.5;\n', 'src/main.ts': "import { discount } from './discount.ts';\nimport { total } from './total.ts';\n\nconsole.info(discount(total([1, 2, 3])));\n" });
  commit(root, 'Añade descuentos');
  git(root, 'switch', '-q', 'staging');
  write(root, { 'src/total.ts': 'export const total = (prices: number[]): number => prices.reduce((sum, price) => sum + Math.max(price, 0), 0);\n' });
  commit(root, 'Arregla los precios negativos');
  git(root, 'switch', '-q', 'development');
  return root;
}
