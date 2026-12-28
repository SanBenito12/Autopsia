import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { judge, Proof, scanProject, verifyProject } from '../src/api';

type Files = Record<string, string | object>;

/** Como si tipos, lint, tests y compilación hubieran pasado: solo queda lo que se ve leyendo el código. */
const EVERYTHING_PASSED: Proof[] = (['scan', 'types', 'lint', 'tests', 'finish', 'build'] as const).map((id) => ({ id, status: 'passed' }));
const OK = 'node -e ""';

let folder: string;
beforeAll(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-planted-')); });
afterAll(() => { fs.rmSync(folder, { recursive: true, force: true }); });

function project(files: Files): string {
  const root = fs.mkdtempSync(path.join(folder, 'p-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

function stateOf(files: Files): string {
  const outcome = scanProject(project(files), { detect: true });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return judge(outcome.result, EVERYTHING_PASSED).state;
}

const tsconfig = { compilerOptions: { strict: true, jsx: 'react-jsx', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, experimentalDecorators: true } };

/** Un proyecto sano por tecnología. Si este no saliera «Listo», las fallas de abajo no demostrarían nada. */
const HEALTHY: Record<string, Files> = {
  'React Native': {
    'package.json': { name: 'app', dependencies: { react: '19.1.0', 'react-native': '0.81.0' } },
    'tsconfig.json': tsconfig,
    'ios/App/PrivacyInfo.xcprivacy': '<plist version="1.0"><dict/></plist>',
    'src/screens/HomeScreen.tsx': "import { Text, View } from 'react-native';\n\nexport function HomeScreen() {\n  return <View><Text>Hola</Text></View>;\n}\n",
    'index.js': "import { AppRegistry } from 'react-native';\nimport { HomeScreen } from './src/screens/HomeScreen';\n\nAppRegistry.registerComponent('app', () => HomeScreen);\n",
  },
  Hono: {
    'package.json': { name: 'api', dependencies: { hono: '4.0.0', zod: '4.0.0' } },
    'tsconfig.json': tsconfig,
    'src/index.ts': "import { Hono } from 'hono';\n\nconst app = new Hono();\napp.get('/health', (c) => c.json({ ok: true }));\n\nexport default app;\n",
  },
  NestJS: {
    'package.json': { name: 'api', dependencies: { '@nestjs/common': '11.0.0', '@nestjs/core': '11.0.0' } },
    'tsconfig.json': tsconfig,
    'src/health.controller.ts': "import { Controller, Get } from '@nestjs/common';\n\n@Controller('health')\nexport class HealthController {\n  @Get()\n  check() {\n    return { ok: true };\n  }\n}\n",
    'src/app.module.ts': "import { Module } from '@nestjs/common';\nimport { HealthController } from './health.controller';\n\n@Module({ controllers: [HealthController] })\nexport class AppModule {}\n",
    'src/main.ts': "import { NestFactory } from '@nestjs/core';\nimport { AppModule } from './app.module';\n\nvoid NestFactory.create(AppModule).then((app) => app.listen(3000));\n",
  },
  'Next.js': {
    'package.json': { name: 'web', dependencies: { next: '16.0.0', react: '19.1.0', 'react-dom': '19.1.0' } },
    'tsconfig.json': tsconfig,
    'app/layout.tsx': "import type { ReactNode } from 'react';\n\nexport default function Layout({ children }: { children: ReactNode }) {\n  return <html lang=\"es\"><body>{children}</body></html>;\n}\n",
    'app/page.tsx': 'export default function Page() {\n  return <h1>Hola</h1>;\n}\n',
  },
  Astro: {
    'package.json': { name: 'sitio', dependencies: { astro: '6.0.0', '@astrojs/react': '5.0.0', react: '19.1.0', 'react-dom': '19.1.0' } },
    'tsconfig.json': tsconfig,
    'src/components/Counter.tsx': "import { useState } from 'react';\n\nexport function Counter() {\n  const [count, setCount] = useState(0);\n  return <button onClick={() => setCount(count + 1)}>{count}</button>;\n}\n",
    'src/pages/index.astro': "---\nimport { Counter } from '../components/Counter';\n---\n<html lang=\"es\"><body><Counter client:visible /></body></html>\n",
  },
};

const screen = (body: string, before = '', files: Files = {}): Files => ({
  ...files,
  'src/screens/HomeScreen.tsx': `import { Pressable, Text, View } from 'react-native';\n${before}\nexport function HomeScreen() {\n${body}\n}\n`,
});
const server = (code: string, before = ''): Files => ({ 'src/index.ts': `import { Hono } from 'hono';\n${before}\nconst app = new Hono();\n${code}\n\nexport default app;\n` });

/** Cada falla va sola: así se sabe que se encuentra esa, y no otra que venía al lado. */
const FAULTS: [stack: string, fault: string, files: Files][] = [
  ['React Native', 'texto fuera de <Text>', screen('  return <View>Hola</View>;')],
  ['React Native', 'un botón que no hace nada', screen('  return <Pressable onPress={() => {}}><Text>Pagar</Text></Pressable>;')],
  ['React Native', 'la dirección de tu equipo', screen("  return <Pressable onPress={() => { void fetch('http://localhost:3000/api').then((r) => r.ok); }}><Text>Ir</Text></Pressable>;")],
  ['React Native', 'un hook dentro de un if', screen("  if (Date.now() > 0) {\n    useState(0);\n  }\n  return <View><Text>Hola</Text></View>;", "import { useState } from 'react';")],
  ['React Native', 'un efecto que no termina nunca', screen('  const [count, setCount] = useState(0);\n  useEffect(() => { setCount(count + 1); });\n  return <View><Text>{count}</Text></View>;', "import { useEffect, useState } from 'react';")],
  ['React Native', 'un paquete sin declarar', screen('  return <View><Text>{format(new Date())}</Text></View>;', "import { format } from 'fecha-bonita';", { 'package-lock.json': '{}' })],
  ['React Native', 'una sesión guardada sin cifrar', screen("  return <Pressable onPress={() => { AsyncStorage.setItem('authToken', 'x').catch(console.error); }}><Text>Entrar</Text></Pressable>;", "import AsyncStorage from '@react-native-async-storage/async-storage';")],
  ['React Native', 'la firma de desarrollo en la versión publicada', { 'android/app/build.gradle': 'android {\n  buildTypes {\n    release {\n      signingConfig signingConfigs.debug\n    }\n  }\n}\n' }],
  ['React Native', 'una versión publicada que se puede depurar', { 'android/app/src/main/AndroidManifest.xml': '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:debuggable="true"/></manifest>' }],
  ['Hono', 'un secreto escrito en el código', server("app.get('/pay', (c) => c.json({ ok: key.length > 0 }));", `const key = '${['sk', 'live'].join('_')}_51H8abcdefGHIJKLmnopQRST';`)],
  ['Hono', 'una clave de firma que se puede adivinar', server("app.get('/me', async (c) => c.json(await sign({ id: 1 }, process.env.JWT_SECRET ?? 'secreto')));", "import { sign } from 'hono/jwt';")],
  ['Hono', 'SQL armado con texto', server("app.get('/users', async (c) => c.json(await db.query(`SELECT * FROM users WHERE id = ${c.req.query('id')}`)));", "import { db } from './db';")],
  ['Hono', 'una orden del sistema armada con texto', server("app.get('/ping', (c) => c.text(execSync(`ping ${c.req.query('host')}`).toString()));", "import { execSync } from 'node:child_process';")],
  ['Hono', 'una respuesta sin esperar', server("const find = async () => ({ id: 1 });\napp.get('/user', (c) => c.json(find()));")],
  ['Hono', 'una ruta tapada por otra', server("app.get('/users/:id', (c) => c.text(c.req.param('id')));\napp.get('/users/me', (c) => c.text('yo'));")],
  ['Hono', 'una ruta que borra datos sin pedir sesión', server("app.delete('/users/:id', async (c) => c.json(await remove(c.req.param('id'))));", "import { remove } from './db';")],
  ['NestJS', 'un controlador que nadie registra', { 'src/app.module.ts': "import { Module } from '@nestjs/common';\n\n@Module({ controllers: [] })\nexport class AppModule {}\n" }],
  ['NestJS', 'una ruta que borra datos sin guard', { 'src/health.controller.ts': "import { Controller, Delete, Param } from '@nestjs/common';\n\n@Controller('users')\nexport class HealthController {\n  @Delete(':id')\n  remove(@Param('id') id: string) {\n    return { id };\n  }\n}\n" }],
  ['Next.js', 'una acción que cambia datos sin comprobar quién llama', { 'app/actions.ts': "'use server';\nimport { db } from './db';\n\nexport async function removeUser(id: string) {\n  await db.user.delete({ where: { id } });\n}\n" }],
  ['Next.js', 'un secreto con el prefijo público', { 'app/page.tsx': "'use client';\n\nexport default function Page() {\n  return <h1>{process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY}</h1>;\n}\n" }],
  ['Next.js', 'un componente de cliente asíncrono', { 'app/page.tsx': "'use client';\n\nexport default async function Page() {\n  const text = await Promise.resolve('Hola');\n  return <h1>{text}</h1>;\n}\n" }],
  ['Astro', 'una isla que no responde', { 'src/pages/index.astro': "---\nimport { Counter } from '../components/Counter';\n---\n<html lang=\"es\"><body><Counter /></body></html>\n" }],
  ['Astro', 'archivos que nadie sabe leer', { 'src/components/Menu.vue': '<template><a href="/">Inicio</a></template>\n' }],
];

describe('un proyecto con fallas puestas a propósito nunca sale «Listo»', { timeout: 60_000 }, () => {
  it.each(Object.entries(HEALTHY))('%s sano sí puede salir «Listo»', (_, files) => {
    expect(stateOf(files)).toBe('ready');
  });

  it.each(FAULTS)('%s: %s', (stack, _, files) => {
    expect(stateOf({ ...HEALTHY[stack], ...files })).not.toBe('ready');
  });
});

describe('lo que solo se sabe al ejecutar', { timeout: 60_000 }, () => {
  const total = 'export const total = (prices: number[]): number => prices.reduce((sum, price) => sum + price, 0);\n';
  const test = "import { total } from './total';\n\nit('suma', () => { expect(total([1, 2])).toBe(3); });\n";
  const base = (scripts: Record<string, string>): Files => ({
    'package.json': { name: 'total', scripts: { typecheck: OK, lint: OK, test: OK, build: OK, ...scripts } },
    'tsconfig.json': { ...tsconfig, exclude: ['**/*.test.ts'] },
    'src/total.ts': total,
    'src/total.test.ts': test,
    'src/main.ts': "import { total } from './total';\n\nconsole.info(total([1]));\n",
  });
  const ready = async (files: Files) => (await verifyProject(project(files), { release: true })).judgement?.state;
  const FAIL = 'node -e "process.exit(1)"';

  it('con todo en verde, «Listo»', async () => {
    expect(await ready(base({}))).toBe('ready');
  });

  it.each(['typecheck', 'lint', 'test', 'build'])('si falla %s, no', async (script) => {
    expect(await ready(base({ [script]: FAIL }))).toBe('not-ready');
  });

  it.each([
    ['ningún test', { 'src/total.test.ts': '' }],
    ['un test que no comprueba nada', { 'src/total.test.ts': "import { total } from './total';\n\nit('suma', () => { total([1, 2]); });\n" }],
    ['pantallas y sin forma de compilar', { 'package.json': { name: 'total', scripts: { typecheck: OK, lint: OK, test: OK }, dependencies: { 'react-dom': '19.1.0' } } }],
  ] as [string, Files][])('con %s, no', async (_, files) => {
    expect(await ready({ ...base({}), ...files })).not.toBe('ready');
  });
});
