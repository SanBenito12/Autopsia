import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createScanSession, judge, scanProject } from '../src/api';
import { ScanResult } from '../src/domain/types';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-frameworks-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}
const install = (...names: string[]) => write({ 'package.json': JSON.stringify({ dependencies: Object.fromEntries(names.map((name) => [name, '*'])) }) });
function scan(run = (folder: string) => scanProject(folder, { detect: true })): ScanResult {
  const outcome = run(root);
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.result;
}
const NEW = /^rule\.(server(Code|Env)|dead|eager|async(Client)|open(Action|Api|Route)|late|nested|debuggable|missingPrivacy|unsafeHtml|unusedExport|direction)/;
const found = (result = scan()) => result.violations.filter((v) => NEW.test(v.diagnostic?.message.code ?? ''))
  .map((v) => `${v.diagnostic?.message.code.slice(5)} ${v.file.replace(/\\/g, '/')}:${v.line}`).sort();

describe('Next.js', () => {
  beforeEach(() => install('next', 'react', 'react-dom', '@prisma/client'));

  it('sigue el código de servidor que llega al navegador a través de otros archivos', () => {
    write({
      'src/app/form.tsx': "'use client';\nimport { save } from './actions';\nimport { load } from '../lib/load';\nimport type { Row } from '../lib/types';\nexport function Form() {\n  const url = process.env.NEXT_PUBLIC_URL;\n  const key = process.env.SECRET_KEY;\n  return <button onClick={() => save(load(url, key) as Row)}>ok</button>;\n}\n",
      'src/lib/load.ts': "import { PrismaClient } from '@prisma/client';\nexport const load = (a: unknown, b: unknown) => new PrismaClient().row.find(a, b);\n",
      'src/lib/types.ts': "import { readFileSync } from 'fs';\nexport interface Row { a: 1 }\nexport const read = readFileSync;\n",
      'src/app/actions.ts': "'use server';\nimport { requireSession } from '../lib/session';\nimport { db } from '../lib/db';\nexport async function save(row: unknown) { await requireSession(); await db.row.create({ data: row }); }\n",
      'src/lib/session.ts': 'export const requireSession = async () => {};\n',
      'src/lib/db.ts': "import { PrismaClient } from '@prisma/client';\nexport const db = new PrismaClient();\n",
      'src/app/page.tsx': "import { Form } from './form';\nimport { read } from '../lib/types';\nexport default async function Page() { return <Form key={read('a', 'utf8')} />; }\n",
    });
    expect(found()).toEqual(['serverCodeInClient src/lib/load.ts:1', 'serverEnvInClient src/app/form.tsx:7']);
  });

  it('una acción que cambia datos necesita sesión; entrar o leer, no', () => {
    write({
      'src/lib/db.ts': "import { PrismaClient } from '@prisma/client';\nexport const db = new PrismaClient();\n",
      'src/lib/guard.ts': "import { cookies } from 'next/headers';\nexport async function me() { const session = await cookies(); return session; }\n",
      'src/actions.ts': "'use server';\nimport { db } from './lib/db';\nimport { me } from './lib/guard';\nexport async function remove(id: string) { await db.row.delete({ where: { id } }); }\nexport async function rename(id: string) { await me(); await db.row.update({ where: { id } }); }\nexport async function signUp(data: string) { await db.user.create({ data }); }\nexport async function list() { return db.row.findMany(); }\n",
      'src/app/page.tsx': "import { db } from '../lib/db';\nexport default function Page() {\n  async function clear() {\n    'use server';\n    await db.row.deleteMany();\n  }\n  return <form action={clear} />;\n}\n",
    });
    expect(found()).toEqual(['openAction src/actions.ts:4', 'openAction src/app/page.tsx:3']);
  });

  it('un componente de cliente no puede ser asíncrono', () => {
    write({ 'src/a.tsx': "'use client';\nexport default async function Card() { return <p>a</p>; }\n", 'src/b.tsx': 'export default async function Page() { return <p>a</p>; }\n' });
    expect(found()).toEqual(['asyncClientComponent src/a.tsx:2']);
  });
});

describe('Astro', () => {
  const COUNTER = "import { useState } from 'react';\nexport default function Counter() {\n  const [n, setN] = useState(0);\n  return <button onClick={() => setN(n + 1)}>{n}</button>;\n}\n";
  beforeEach(() => {
    install('astro', 'react', '@astrojs/react');
    write({
      'src/components/Counter.tsx': COUNTER,
      'src/components/Title.tsx': 'export default function Title() { return <h1>a</h1>; }\n',
      'src/components/Card.astro': '<article><slot /></article>\n',
      'src/lib/date.ts': "export const today = () => 'hoy';\nexport const unused = 1;\n",
    });
  });
  const page = (body: string, front = '') => write({ 'src/pages/index.astro': `---\nimport Counter from '../components/Counter';\nimport Title from '../components/Title.tsx';\nimport Card from '../components/Card.astro';\nimport { today } from '../lib/date';\n${front}---\n${body}\n` });

  it('entra en el mapa con sus imports y sin marcar como sin uso lo que usa la plantilla', () => {
    page('<Card><Title /><Counter client:visible /></Card>\n<p>{today()}</p>');
    const result = scan();
    const home = result.graph.find((node) => node.path.endsWith('index.astro'));
    expect(home?.internalImports.map((file) => path.basename(file))).toEqual(['Counter.tsx', 'Title.tsx', 'Card.astro', 'date.ts']);
    expect(result.analysis?.complete).toBe(true);
    expect(result.configWarnings?.map((warning) => warning.diagnostic?.message.code)).not.toContain('smell.unsupportedFiles');
    expect(found(result)).toEqual(['unusedExport src/lib/date.ts:2']);
  });

  it('una isla con estado sin client:* no responde', () => {
    page('<!-- <Counter /> -->\n<Counter />\n<Counter client:load />\n<Title />\n<p>{today()}</p>');
    expect(found()).toContain('deadIsland src/pages/index.astro:8');
    expect(found().filter((entry) => entry.startsWith('deadIsland'))).toHaveLength(1);
  });

  it('avisa de demasiadas islas inmediatas, HTML sin limpiar y variables que no llegan al navegador', () => {
    write({ 'src/components/Counter.tsx': `${COUNTER}export const key = import.meta.env.API_KEY;\nexport const site = import.meta.env.PUBLIC_SITE;\n` });
    page(`${'<Counter client:load />\n'.repeat(4)}<div set:html={post.body} />\n<div set:html={'<b>fijo</b>'} />\n<p>{today()}</p>`, 'const post = await load();\nconst secret = import.meta.env.API_KEY;\n');
    expect(found()).toEqual(expect.arrayContaining(['eagerIslands src/pages/index.astro:9', 'unsafeHtml src/pages/index.astro:13', 'serverEnvInClient src/components/Counter.tsx:6']));
    expect(found().filter((entry) => /unsafeHtml|serverEnv/.test(entry))).toHaveLength(2);
  });

  it('un <script> corre en el navegador: allí no llegan las variables privadas', () => {
    page([
      '<Counter client:load /><Title /><Card /><p>{today()}</p>',
      '<!-- <script>import.meta.env.OLD_KEY</script> -->',
      '<script define:vars={{ from: import.meta.env.SERVER_SIDE }}>',
      '  // import.meta.env.COMMENTED',
      '  fetch("https://example.com/" + import.meta.env.PUBLIC_SITE);',
      '  const key = import.meta.env.API_KEY;',
      '  send(import.meta.env.API_KEY);',
      '</script>',
    ].join('\n'));
    expect(found()).toEqual(expect.arrayContaining(['serverEnvInClient src/pages/index.astro:12']));
    expect(found().filter((entry) => entry.startsWith('serverEnv'))).toHaveLength(1);
  });

  it('un HTML que sale de los iconos del proyecto no es de un visitante', () => {
    write({ 'src/lib/icons.ts': 'export const icons: Record<string, string> = {};\n' });
    page('<g set:html={icon} />\n<g set:html={icons.cart} />\n<p set:html={post.body} />\n<p>{today()}</p>', "import { icons } from '../lib/icons';\nconst icon = icons[Astro.props.name];\nconst post = await load();\n");
    expect(found().filter((entry) => entry.startsWith('unsafeHtml'))).toEqual(['unsafeHtml src/pages/index.astro:12']);
  });

  it('ordenar lo que se acaba de pedir no cambia nada compartido', () => {
    page('<p>{today()}{posts.length}</p>', "const posts = await fetch('/a').then((r) => r.json());\nposts.sort();\n");
    expect(scan().violations.map(({ diagnostic }) => diagnostic?.message.code)).not.toContain('rule.stateMutation');
  });

  it('un .vue que existe no es un import roto, pero nadie lo leyó: falta comprobarlo', () => {
    write({ 'src/components/Cart.vue': '<template />\n' });
    page('<Cart client:load />\n<p>{today()}</p>', "import Cart from '../components/Cart.vue';\n");
    const result = scan();
    expect(result.analysis?.unresolvedInternalDependencies).toBe(0);
    const passed = (['types', 'lint', 'tests', 'build'] as const).map((id) => ({ id, status: 'passed' as const }));
    expect(judge({ ...result, violations: [] }).missing).toContain('scan');
    expect(judge({ ...result, violations: [], configWarnings: [] }, [{ id: 'scan', status: 'passed' }, ...passed]).state).toBe('ready');
  });

  it('un botón que conecta el <script> de la página no está sin acción', () => {
    page('<button id="menu" type="button">Menú</button>\n<button>Tema</button>\n<script>document.getElementById("menu")?.addEventListener("click", () => {});</script>');
    expect(found().filter((entry) => entry.startsWith('inertControl'))).toEqual([]);
  });

  it('el modo observar también vuelve a leer los .astro', () => {
    const session = createScanSession();
    initLayers();
    page('<Counter client:load />\n<p>{today()}</p>');
    expect(found(scan((folder) => session.scan(folder)))).not.toContain('deadIsland src/pages/index.astro:7');
    page('<Counter />\n<p>{today()}</p>');
    expect(found(scan((folder) => session.scan(folder)))).toContain('deadIsland src/pages/index.astro:7');
  });
  const initLayers = () => write({ 'autopsia.config.json': JSON.stringify({ layers: [], dataAccessModules: [], noDirectDataAccessIn: [] }) });
});

describe('Hono', () => {
  it('cors registrado después de una ruta no la cubre; la sesión puede ir después de lo público', () => {
    install('hono');
    write({ 'src/index.ts': "import { Hono } from 'hono';\nimport { cors } from 'hono/cors';\nimport { requireAuth } from './auth';\nconst app = new Hono();\napp.get('/health', (c) => c.text('ok'));\napp.use('*', cors());\napp.get('/plans', (c) => c.text('ok'));\napp.use('*', requireAuth);\napp.get('/me', (c) => c.text('ok'));\nexport default app;\n", 'src/auth.ts': 'export const requireAuth = async (_c: unknown, next: () => Promise<void>) => next();\n' });
    expect(found()).toEqual(['lateMiddleware src/index.ts:5']);
  });
});

describe('React Native', () => {
  beforeEach(() => install('react', 'react-native'));

  it('una lista dentro de un ScrollView en la misma dirección', () => {
    const list = (props = '') => `<FlatList ${props} data={rows} keyExtractor={key} renderItem={item} />`;
    const screen = (body: string) => `import { FlatList, ScrollView, View } from 'react-native';\nimport { rows, key, item } from './rows';\nexport const A = () => (\n  <View>\n${body}\n  </View>\n);\n`;
    write({ 'src/rows.ts': 'export const rows = [];\nexport const key = () => "a";\nexport const item = () => null;\n',
      'src/A.tsx': screen([`<ScrollView><View>${list()}</View></ScrollView>`, `<ScrollView>${list('horizontal')}</ScrollView>`, `<ScrollView>${list('scrollEnabled={false}')}</ScrollView>`, list(), `<ScrollView horizontal>${list('horizontal')}</ScrollView>`].join('\n')) });
    expect(found()).toEqual(['nestedList src/A.tsx:5', 'nestedList src/A.tsx:9']);
  });

  it('ajustes nativos con los que las tiendas rechazan la app', () => {
    write({
      'App.tsx': 'export default function App() { return null; }\n',
      'android/app/src/main/AndroidManifest.xml': '<manifest>\n  <application android:debuggable="true" />\n</manifest>\n',
      'ios/App/Info.plist': '<plist></plist>\n',
    });
    expect(found()).toEqual(['debuggableRelease android/app/src/main/AndroidManifest.xml:2', 'missingPrivacy ios/App/Info.plist:1']);
    write({ 'ios/App/PrivacyInfo.xcprivacy': '<plist></plist>\n', 'android/app/src/main/AndroidManifest.xml': '<manifest><application /></manifest>\n' });
    expect(found()).toEqual([]);
  });
});

describe('tecnologías y aciertos', () => {
  const names = (result = scan()) => result.technologies?.map(({ name, version, platforms }) => [name, version, platforms?.join('+')].filter(Boolean).join(' '));

  it('reconoce lo que usa el proyecto, sin repetir lo que ya se sobreentiende', () => {
    write({ 'package.json': JSON.stringify({ dependencies: { next: '^16.2.0', react: '19', 'drizzle-orm': '~0.44.1' }, devDependencies: { typescript: '^7.1.0' } }), 'src/a.ts': '' });
    expect(names()).toEqual(['Next.js 16', 'Drizzle 0.44', 'TypeScript 7']);
    write({ 'package.json': JSON.stringify({ dependencies: { 'react-native': '0.81.4', react: '19' } }), 'ios/Podfile': '', 'android/build.gradle': '' });
    expect(names()).toEqual(['React Native 0.81 iOS+Android']);
  });

  it('en un monorepo mira cada parte y prefiere la versión instalada', () => {
    write({ 'package.json': '{ "workspaces": ["apps/*"] }', 'apps/api/package.json': JSON.stringify({ dependencies: { hono: 'catalog:' } }), 'apps/api/node_modules/hono/package.json': '{ "version": "4.9.1" }', 'apps/web/package.json': JSON.stringify({ dependencies: { astro: '^5.0.0' } }) });
    expect(names()).toEqual(['Astro 5', 'Hono 4']);
  });

  it('encuentra las partes que declara pnpm-workspace.yaml o package.json, se llamen como se llamen', () => {
    write({ 'package.json': '{}', 'pnpm-workspace.yaml': "packages:\n  # la web\n  - web\n  - 'servers/*'\n  - '!servers/old'\ncatalog:\n  - nada\n", 'web/package.json': JSON.stringify({ dependencies: { astro: '^5.0.0' } }), 'servers/api/package.json': JSON.stringify({ dependencies: { hono: '^4.0.0' } }), 'nada/package.json': JSON.stringify({ dependencies: { vue: '^3.0.0' } }) });
    expect(names()).toEqual(['Astro 5', 'Hono 4']);
    write({ 'package.json': '{ "workspaces": { "packages": ["nada"] } }', 'pnpm-workspace.yaml': '' });
    expect(names()).toEqual(['Vue 3']);
  });

  it('solo presume de lo que comprobó y salió limpio', () => {
    install('hono');
    const strengths = () => scan().strengths?.map(({ code }) => code.slice('strength.'.length));
    const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((name) => [`src/${name}.ts`, `export const ${name} = 1;\n`]));
    write({ ...files, 'src/a.test.ts': "import { a } from './a';\nit('vale uno', () => { expect(a).toBe(1); });\n" });
    expect(strengths()).toEqual(['security', 'cycles', 'tests']);
    write({ 'src/a.ts': "import { b } from './b';\nexport const a = b;\n", 'src/b.ts': "import { a } from './a';\nexport const b = a;\nexport const secret = process.env.JWT_SECRET || 'secret';\n", 'src/a.test.ts': "it('nada', () => {});\n" });
    expect(strengths()).toEqual([]);
  });
});

describe('lo que no se puede demostrar no bloquea', () => {
  const certainty = (rule: string) => scan().violations.filter((v) => v.rule === rule).map((v) => v.confidence);

  it('un ciclo solo falla seguro si los dos archivos se necesitan al cargar', () => {
    install('react');
    write({ 'src/a.ts': "import { b } from './b';\nexport const a = () => b();\n", 'src/b.ts': "import { a } from './a';\nexport const b = (): unknown => a;\n" });
    expect(certainty('circular-deps')).toEqual(['probable']);
    write({ 'src/a.ts': "import { B } from './b';\nexport class A extends B {}\n", 'src/b.ts': "import { A } from './a';\nexport class B { static other = new A(); }\n" });
    expect(certainty('circular-deps')).toEqual(['confirmed']);
    write({ 'src/a.ts': "import { B } from './b';\nexport class A { b = new B(); one(x: B) { return x; } }\n", 'src/b.ts': "import { A } from './a';\nexport class B { static other = new A(); }\n" });
    expect(certainty('circular-deps')).toEqual(['probable']);
  });

  it('dos servicios de Nest que se inyectan uno a otro no arrancan, salvo con forwardRef', () => {
    install('@nestjs/common');
    const service = (own: string, other: string, inject = '') => `import { ${other} } from './${other.toLowerCase()}';\nimport { forwardRef, Inject, Injectable } from '@nestjs/common';\n@Injectable()\nexport class ${own} { constructor(${inject}private readonly other: ${other}) {} }\n`;
    write({ 'src/a.ts': service('A', 'B'), 'src/b.ts': service('B', 'A') });
    expect(certainty('circular-deps')).toEqual(['confirmed']);
    write({ 'src/a.ts': service('A', 'B', '@Inject(forwardRef(() => B)) '), 'src/b.ts': service('B', 'A', '@Inject(forwardRef(() => A)) ') });
    expect(certainty('circular-deps')).toEqual(['probable']);
  });

  it('dos módulos de Nest en círculo piden revisión y dicen por qué, salvo con forwardRef', () => {
    install('@nestjs/common');
    const module = (own: string, other: string, use = `${other}Module`) => `import { forwardRef, Module } from '@nestjs/common';\nimport { ${other}Module } from './${other.toLowerCase()}.module';\n@Module({ imports: [${use}] })\nexport class ${own}Module {}\n`;
    const cycles = () => scan().violations.filter(({ rule }) => rule === 'circular-deps').map(({ confidence, diagnostic }) => [confidence, diagnostic?.message.code]);
    write({ 'src/users.module.ts': module('Users', 'Bikes'), 'src/bikes.module.ts': module('Bikes', 'Users') });
    expect(cycles()).toEqual([['probable', 'rule.moduleCycle']]);
    write({ 'src/users.module.ts': module('Users', 'Bikes', 'forwardRef(() => BikesModule)'), 'src/bikes.module.ts': module('Bikes', 'Users', 'forwardRef(() => UsersModule)') });
    expect(cycles()).toEqual([['suggestion', 'rule.cycle']]);
  });

  it('un paquete sin declarar solo es seguro si hay con qué comprobarlo', () => {
    install('hono');
    write({ 'src/a.ts': "import x from 'left-pad';\nexport const a = x;\n", 'src/b.js': "export const c = require('settings.json');\n" });
    expect(certainty('broken-flow')).toEqual(['probable']);
    write({ 'package-lock.json': '{ "packages": { "node_modules/hono": {} } }' });
    expect(certainty('broken-flow')).toEqual(['confirmed']);
  });

  it('un servidor que solo se conoce al ejecutar no se compara con las rutas propias si ninguna encaja', () => {
    install('hono', 'react-dom');
    write({
      'src/index.ts': "import { Hono } from 'hono';\nconst app = new Hono();\napp.get('/api/v1/users', (c) => c.json([]));\nexport default app;\n",
      'src/cms.ts': "export const cms = () => fetch(process.env.CMS_HOST + '/api/v1/graphql', { method: 'POST' });\n",
    });
    expect(certainty('api-calls')).toEqual([]);
    write({ 'src/own.ts': "export const own = () => fetch(`${process.env.CMS_HOST}/api/v1/users`);\n" });
    expect(certainty('api-calls')).toEqual(['confirmed']);
  });
});
