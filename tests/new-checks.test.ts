import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initProject, scanProject } from '../src/api';
import { Violation } from '../src/domain/types';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-new-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

function scan(): Violation[] {
  const outcome = scanProject(root, { detect: true });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.result.violations;
}

const found = (rule: string): string[] => scan().filter((v) => v.rule === rule).map((v) => `${v.file.replace(/\\/g, '/')}:${v.line}`);

describe('unused-export', () => {
  it('señala solo lo que nadie importa en archivos que sí se usan', () => {
    write({
      'src/domain/price.ts': [
        'export const used = 1;', 'export const dead = 2;', 'export function renamed() {}', 'export class Lazy {}',
        'export interface Shape { a: 1 }', 'export const tested = 3;', 'export default 4;',
      ].join('\n'),
      'src/domain/all.ts': 'export const first = 1;\nexport const second = 2;\n',
      'src/domain/lazy.ts': 'export const third = 1;\nexport const fourth = 2;\n',
      'src/domain/entry.ts': 'export const nobodyImportsThisFile = 1;\n',
      'src/domain/index.ts': "export { Lazy } from './price';\nexport const publicApi = 1;\n",
      'src/presentation/Home.ts': [
        "import value, { used, renamed as other } from '../domain/price';", "import * as all from '../domain/all';",
        "import { Lazy } from '../domain';", "export const load = () => import('../domain/lazy');", 'console.info(value, used, other, all, Lazy);',
      ].join('\n'),
      'src/domain/price.test.ts': "import { tested } from './price';\nconsole.info(tested);\n",
    });
    expect(found('unused-export')).toEqual(['src/domain/price.ts:2']);
  });

  it('no toca un archivo del que solo se importan tipos: App.tsx lo usa quien arranca la app', () => {
    write({
      'src/domain/App.ts': 'export type Routes = { home: undefined };\nexport const App = 1;\n',
      'src/presentation/Home.ts': "import type { Routes } from '../domain/App';\nexport let routes: Routes;\n",
    });
    expect(found('unused-export')).toEqual([]);
  });

  it('avisa sin romper el CI y se puede apagar o documentar', () => {
    write({
      'src/domain/a.ts': 'export const used = 1;\n// autopsia-ignore-next-line unused-export -- lo usa otro paquete\nexport const dead = 2;\n',
      'src/domain/b.ts': "import { used } from './a';\nconsole.info(used);\n",
    });
    expect(found('unused-export')).toEqual([]);
    write({ 'src/domain/a.ts': 'export const used = 1;\nexport const dead = 2;\n' });
    expect(scan().find((v) => v.rule === 'unused-export')?.severity).toBe('warning');
    const { config } = initProject(root);
    write({ 'autopsia.config.json': JSON.stringify({ ...config, rules: { 'unused-export': 'off' } }) });
    expect(found('unused-export')).toEqual([]);
  });
});

describe('estado derivado en un efecto', () => {
  const component = (body: string) => [
    "import { useEffect, useState } from 'react';", 'export function List({ items, id }) {', body, '  return <p>{items.length}</p>;', '}',
  ].join('\n');
  const derived = (body: string): string[] => {
    write({ 'src/presentation/List.tsx': component(body) });
    return scan().filter((v) => v.diagnostic?.message.code === 'rule.derivedState').map((v) => String(v.line));
  };

  it('detecta un valor que sale entero de las dependencias', () => {
    expect(derived('  const [total, setTotal] = useState(0);\n  useEffect(() => { setTotal(items.length); }, [items]);')).toEqual(['4']);
    expect(derived("  const [open, setOpen] = useState([]);\n  useEffect(() => setOpen(items.filter((i) => i.open)), [items]);")).toEqual(['4']);
  });

  it.each([
    ['una petición', '  const [d, setD] = useState();\n  useEffect(() => { load(id).then(setD); }, [id]);'],
    ['una función que puede leer algo externo', '  const [d, setD] = useState();\n  useEffect(() => { setD(read(id)); }, [id]);'],
    ['otro punto que también cambia el estado', '  const [d, setD] = useState(id);\n  useEffect(() => { setD(id); }, [id]);\n  const clear = () => setD(null);'],
    ['más trabajo en el efecto', '  const [d, setD] = useState(id);\n  useEffect(() => { track(id); setD(id); }, [id]);'],
    ['un valor fijo', '  const [ready, setReady] = useState(false);\n  useEffect(() => { setReady(true); }, []);'],
  ])('no confunde %s', (_, body) => {
    expect(derived(body)).toEqual([]);
  });
});

describe('preset feature-sliced', () => {
  const app = {
    'src/app/index.tsx': "import { Home } from '../pages/home';\nexport const App = Home;\n",
    'src/pages/home/index.ts': "import { cart } from '../../features/cart';\nexport const Home = cart;\n",
    'src/features/cart/index.ts': "import { user } from '../../entities/user';\nimport { http } from '../../shared/api';\nexport const cart = [user, http];\n",
    'src/entities/user/index.ts': "export { user } from './model';\n",
    'src/entities/user/model.ts': 'export const user = 1;\n',
    'src/shared/api/index.ts': 'export const http = 1;\n',
  };

  it('se detecta solo y una estructura correcta sale limpia y completa', () => {
    write(app);
    const { config, hasNoLayers } = initProject(root);
    expect(hasNoLayers).toBe(false);
    expect(config?.layers.map(({ name, allowedDependencies }) => [name, allowedDependencies])).toEqual([
      ['app', ['pages', 'features', 'entities', 'shared']],
      ['pages', ['features', 'entities', 'shared']],
      ['features', ['entities', 'shared']],
      ['entities', ['shared']],
      ['shared', []],
    ]);
    const outcome = scanProject(root);
    expect(outcome.ok && outcome.result.violations).toEqual([]);
    expect(outcome.ok && outcome.result.analysis?.complete).toBe(true);
  });

  it('impide subir de capa, saltarse el index y usar otro slice de la misma capa', () => {
    write({
      ...app,
      'src/entities/user/bad.ts': "import { cart } from '../../features/cart';\nexport const x = cart;\n",
      'src/features/user/index.ts': "import { user } from '../../entities/user/model';\nexport const login = user;\n",
      'src/features/pay/index.ts': "import { cart } from '../cart';\nimport { a } from '../cart/@x/pay';\nexport const pay = [cart, a];\n",
      'src/features/cart/@x/pay.ts': 'export const a = 1;\n',
    });
    initProject(root);
    expect(found('dependency-direction')).toEqual(['src/entities/user/bad.ts:1']);
    expect(found('feature-boundaries')).toEqual(['src/features/pay/index.ts:1', 'src/features/user/index.ts:1']);
  });
});
