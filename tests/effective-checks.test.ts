import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createScanSession, scanProject } from '../src/api';
import { Violation } from '../src/domain/types';

/** Fallas que antes pasaban sin aviso y falsas alarmas que ya no deben salir. */
let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-effective-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, string | object>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
}

function violations(): Violation[] {
  const outcome = scanProject(root, { detect: true });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.result.violations;
}

/** `archivo:línea certeza` de los hallazgos de un tipo. */
const found = (code: string): string[] => violations().filter((violation) => violation.diagnostic?.message.code === `rule.${code}`)
  .map(({ file, line, confidence }) => `${file.replace(/\\/g, '/')}:${line} ${confidence}`);

const dependencies = (...names: string[]) => ({ dependencies: Object.fromEntries(names.map((name) => [name, '*'])) });
const tsconfig = { compilerOptions: { strict: true, jsx: 'react-jsx', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, types: [] } };

describe('React Native', () => {
  beforeEach(() => write({ 'package.json': dependencies('react', 'react-native', '@react-navigation/native', '@react-navigation/native-stack'), 'tsconfig.json': tsconfig }));

  const navigator = [
    "import { createNativeStackNavigator } from '@react-navigation/native-stack';",
    'const Stack = createNativeStackNavigator();',
    'export const Root = () => <Stack.Navigator><Stack.Screen name="Orders" component={Orders} /></Stack.Navigator>;',
  ].join('\n');

  it('sigue la navegación a través de una función propia y de un `as never`', () => {
    write({
      'src/navigation/Root.tsx': navigator,
      'src/navigation/ref.ts': "export const navigationRef = { current: null as any };\nexport function goTo(screen: string) {\n  (navigationRef.current.navigate as any)(screen);\n}\n",
      'src/Menu.tsx': [
        "import { goTo } from './navigation/ref';",
        'export function Menu({ navigation, onClose }: any) {',
        '  const navigate = (screen: string) => { onClose(); navigation.navigate(screen as never); };',
        "  return [() => navigate('Orders'), () => navigate('Order'), () => goTo('Ordrs'), () => navigation.navigate('Ordersss' as never)];",
        '}',
      ].join('\n'),
    });
    expect(found('unknownScreen')).toEqual(['src/Menu.tsx:4 confirmed', 'src/Menu.tsx:4 confirmed', 'src/Menu.tsx:4 confirmed']);
  });

  it('no toma por pantalla el texto que recibe otra función', () => {
    write({
      'src/navigation/Root.tsx': navigator,
      'src/Menu.tsx': "export function Menu({ navigation }: any) {\n  const openMenu = (label: string) => { console.debug(label); navigation.navigate('Orders'); };\n  return () => openMenu('Pedidos');\n}\n",
    });
    expect(found('unknownScreen')).toEqual([]);
  });

  const component = (body: string) => `import { useEffect, useState } from 'react';\nexport function useThing(id: string) {\n${body}\n}\n`;

  it.each([
    ['setCount(count + 1)', 'const [count, setCount] = useState(0);', '[count]'],
    ['setCount((previous) => previous + 1)', 'const [count, setCount] = useState(0);', '[count]'],
    ['setItems([...items, id])', 'const [items, setItems] = useState<string[]>([]);', '[id, items]'],
    ['setIsOpen(!isOpen)', 'const [isOpen, setIsOpen] = useState(false);', '[isOpen]'],
  ])('un efecto que se activa a sí mismo: %s', (change, state, watched) => {
    write({ 'src/useThing.ts': component(`  ${state}\n  useEffect(() => { ${change}; }, ${watched});`) });
    expect(found('loopingEffect')).toEqual(['src/useThing.ts:4 confirmed']);
    expect(found('derivedState')).toEqual([]);
  });

  it.each([
    ['llega a un valor y se queda', 'const [name, setName] = useState("");', 'setName(name.trim());', '[name]'],
    ['solo cambia a veces', 'const [count, setCount] = useState(0);', 'if (count < 3) setCount(count + 1);', '[count]'],
    ['sale antes de cambiar', 'const [count, setCount] = useState(0);', 'if (count > 3) return; setCount(count + 1);', '[count]'],
    ['no vigila lo que cambia', 'const [count, setCount] = useState(0);', 'setCount((previous) => previous + 1);', '[id]'],
  ])('no acusa a un efecto que %s', (_, state, change, watched) => {
    write({ 'src/useThing.ts': component(`  ${state}\n  useEffect(() => { ${change} }, ${watched});`) });
    expect(found('loopingEffect')).toEqual([]);
  });

  it('avisa del componente propio al que le falta la función que necesita', () => {
    write({
      'src/Action.tsx': "import { Pressable, Text } from 'react-native';\ninterface Props { label: string; onPress: () => void; onLongPress?: () => void; onClose: (() => void) | undefined }\nexport const Action = ({ label, onPress }: Props) => <Pressable onPress={onPress}><Text>{label}</Text></Pressable>;\n",
      'src/Home.tsx': "import { Action } from './Action';\nexport const Home = (props: any) => <>\n  <Action label=\"Pagar\" onClose={undefined} />\n  <Action label=\"Ver\" onClose={undefined} onPress={() => props.open()} />\n  <Action {...props} />\n</>;\n",
    });
    expect(found('missingHandler')).toEqual(['src/Home.tsx:3 confirmed']);
  });

  const safe = 'async () => { try { await fetch("https://example.com"); } catch { console.warn("sin red"); } }';
  const risky = 'async () => { await fetch("https://example.com"); }';
  const card = "interface Props { onOpen: (id: string) => Promise<void> }\nexport function Card({ onOpen }: Props) {\n  return () => { onOpen('1'); };\n}\n";
  const list = (handler: string) => `import { Card } from './Card';\nexport function List() {\n  const open = ${handler};\n  return <Card onOpen={open} />;\n}\n`;

  it('una promesa recibida por props no avisa si quien la pasa ya atiende el error', () => {
    write({ 'src/Card.tsx': card, 'src/List.tsx': list(safe) });
    expect(found('floatingPromise')).toEqual([]);
    write({ 'src/Other.tsx': list(risky) });
    expect(found('floatingPromise')).toEqual(['src/Card.tsx:3 probable']);
  });

  it('el análisis incremental también se entera de que cambió lo que se pasa', () => {
    write({ 'src/Card.tsx': card, 'src/List.tsx': list(safe) });
    const session = createScanSession('on');
    const count = () => {
      const outcome = session.scan(root, { detect: true });
      return outcome.ok ? outcome.result.violations.filter(({ rule }) => rule === 'bug-risk').length : -1;
    };
    expect(count()).toBe(0);
    write({ 'src/List.tsx': list(risky) });
    expect(count()).toBe(1);
  });

  it.each([[safe, 0], [risky, 1]])('sigue las funciones que se reparten con un contexto: %s', (logout, alarms) => {
    write({
      'src/session.tsx': [
        "import { createContext, useContext, useMemo } from 'react';",
        'interface Session { logout: () => Promise<void> }',
        'const SessionContext = createContext<Session | null>(null);',
        `export function SessionProvider({ children }: any) {\n  const logout = ${logout};`,
        '  const value = useMemo(() => ({ logout }), [logout]);',
        '  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;\n}',
        'export const useSession = (): Session => {\n  const session = useContext(SessionContext);\n  if (!session) throw new Error("Falta SessionProvider");\n  return session;\n};',
      ].join('\n'),
      'src/Profile.tsx': "import { useSession } from './session';\nexport function useProfile() {\n  const { logout } = useSession();\n  return () => { logout(); };\n}\n",
    });
    expect(found('floatingPromise')).toHaveLength(alarms);
  });

  it('leer JSON dentro del try no deja la promesa sin atender', () => {
    write({ 'src/store.ts': 'declare const box: { get(): Promise<string | null> };\nasync function load() {\n  try {\n    const raw = await box.get();\n    return raw ? JSON.parse(raw) : null;\n  } catch {\n    return null;\n  }\n}\nexport function start() {\n  load().then((value) => console.debug(value));\n}\n' });
    expect(found('floatingPromise')).toEqual([]);
  });

  it('ordenar un grupo que arma la propia función no cambia nada de nadie', () => {
    write({ 'src/groups.ts': [
      'interface Entry { day: string; at: number }',
      'export function byDay(entries: Entry[]) {',
      '  const days = new Map<string, { list: Entry[] }>();',
      '  for (const entry of entries) { if (!days.has(entry.day)) days.set(entry.day, { list: [] }); days.get(entry.day)!.list.push(entry); }',
      '  return Array.from(days.entries()).map(([day, group]) => ({ day, list: group.list.sort((a, b) => a.at - b.at) }));',
      '}',
      'export const sorted = (props: { group: { list: Entry[] } }) => props.group.list.sort((a, b) => a.at - b.at);',
    ].join('\n') });
    expect(found('stateMutation')).toEqual(['src/groups.ts:7 probable']);
  });

  it('una carpeta `core` con componentes no es la capa de negocio', () => {
    write({
      'src/core/context/Theme.tsx': "import { createContext } from 'react';\nexport const Theme = createContext('claro');\n",
      'src/presentation/Home.tsx': "import { Theme } from '../core/context/Theme';\nexport const Home = () => <Theme.Provider value=\"oscuro\">{null}</Theme.Provider>;\n",
    });
    expect(violations().filter(({ rule }) => rule === 'domain-purity' || rule === 'forbidden-external')).toEqual([]);
  });
});

describe('servidores', () => {
  beforeEach(() => write({ 'package.json': dependencies('hono', 'zod', '@prisma/client', 'drizzle-orm'), 'tsconfig.json': tsconfig }));

  it('un cambio de Prisma sin await nunca llega a la base de datos, con o sin el cliente generado', () => {
    const service = (type: string) => [
      `declare const prisma: { $transaction<T>(run: (tx: ${type}) => Promise<T>): Promise<T> };`,
      type === 'any' ? '' : 'interface PrismaPromise<T> extends Promise<T> { lazy: true }\ninterface Client { bike: { update(args: object): PrismaPromise<object> } }',
      'export const remove = (id: string) => prisma.$transaction(async (tx) => {',
      '  tx.bike.update({ where: { id }, data: { deletedAt: new Date() } });',
      '  void tx.bike.update({ where: { id }, data: {} });',
      '  await tx.bike.update({ where: { id }, data: {} });',
      '  return tx.bike.update({ where: { id }, data: {} });',
      '});',
    ].join('\n');
    write({ 'src/any.ts': service('any') });
    expect(found('lostQuery')).toEqual(['src/any.ts:4 confirmed', 'src/any.ts:5 confirmed']);
    write({ 'src/any.ts': service('Client') });
    expect(found('lostQuery')).toEqual(['src/any.ts:5 confirmed', 'src/any.ts:6 confirmed']);
  });

  it('Drizzle tampoco manda lo que nadie espera, pero ejecutar otra cosa no se confunde', () => {
    write({ 'src/users.ts': "import { eq } from 'drizzle-orm';\ndeclare const db: any; declare const users: any; declare const cache: { delete(key: string): boolean };\nexport async function rename(id: string) {\n  db.update(users).set({ name: 'x' }).where(eq(users.id, id));\n  await db.delete(users);\n  cache.delete(id);\n}\n" });
    expect(found('lostQuery')).toEqual(['src/users.ts:4 confirmed']);
  });

  const KEY = ['k9F2xQ7v', 'Lm3Zt8Rb', '1Ws6Yd4Hc'].join('');

  it('encuentra secretos sin formato conocido, y no enseña su valor', () => {
    write({ 'src/keys.ts': `export const signingKey = '${KEY}';\nexport const options = { clientSecret: '${KEY}', apiKey: '${KEY}' };\nexport const url = 'postgresql://app:${KEY}@db.example.net:5432/app';\n` });
    expect(found('hardcodedSecret')).toEqual(['src/keys.ts:1 confirmed', 'src/keys.ts:2 confirmed', 'src/keys.ts:2 probable', 'src/keys.ts:3 confirmed']);
    expect(JSON.stringify(violations())).not.toContain(KEY);
  });

  it.each([
    ["const passwordLabel = 'ContraseñaDeLaCuenta2024'"], ["const secretName = 'BackendSigningSecretV2Prod'"], ["const apiKey = 'your-api-key-goes-here-1234'"],
    ["const url = 'postgresql://postgres:postgres@localhost:5432/app'"], ["const url = 'postgresql://app:Local2024x@db:5432/app'"],
    ["const passwordRoute = '/auth/reset-password'"], [`const buildId = '${KEY}'`],
  ])('no toma por secreto: %s', (line) => {
    write({ 'src/keys.ts': `export ${line};\n` });
    expect(found('hardcodedSecret')).toEqual([]);
  });

  const routes = (guard: string, handler = 'const user = c.get("user");\n    return c.json(await deps.save(user.id));') => [
    "import { Hono } from 'hono';",
    'interface Deps { requireAuth: any; limit: any; save(id: string): Promise<object> }',
    'export function createNotes(deps: Deps) {',
    `  return new Hono<any>().post('/', deps.limit, ${guard}async (c) => {\n    ${handler}\n  });`,
    '}',
  ].join('\n');
  const app = "import { Hono } from 'hono';\nimport { createNotes } from './notes';\nimport { createTags } from './tags';\ndeclare const deps: any;\nexport default new Hono().route('/notes', createNotes(deps)).route('/tags', createTags(deps));\n";

  it('leer el usuario no es comprobar la sesión', () => {
    write({ 'src/index.ts': app, 'src/notes.ts': routes('deps.requireAuth, '), 'src/tags.ts': routes('').replace('createNotes', 'createTags') });
    expect(found('openRoute')).toEqual(['src/tags.ts:4 probable']);
    expect(violations().find(({ diagnostic }) => diagnostic?.message.code === 'rule.openRoute')?.message).toContain('/tags');
    write({ 'src/tags.ts': routes('', 'const user = c.get("user");\n    if (!user) return c.json({}, 401);\n    return c.json(await deps.save(user.id));').replace('createNotes', 'createTags') });
    expect(found('openRoute')).toEqual([]);
  });

  it('comprobar el captcha no valida el resto del cuerpo', () => {
    const register = (read: string) => routes('deps.requireAuth, ', `${read}\n    await verifyHuman(captchaToken);\n    return c.json(await deps.save(input));`).replace("'hono';", "'hono';\ndeclare function verifyHuman(token: string): Promise<void>;\ndeclare const schema: { parse(value: unknown): any };");
    write({ 'src/index.ts': app, 'src/tags.ts': routes('deps.requireAuth, ').replace('createNotes', 'createTags'), 'src/notes.ts': register('const { captchaToken, ...input } = await c.req.json();') });
    expect(found('contractInput')).toHaveLength(1);
    write({ 'src/notes.ts': register('const { captchaToken, ...input } = schema.parse(await c.req.json());') });
    expect(found('contractInput')).toEqual([]);
  });

  it('con pnpm, un paquete que solo trae otro no se puede usar; en un script no frena la app', () => {
    write({
      'pnpm-lock.yaml': 'packages:\n  envfile@16.0.0: {}\n', 'node_modules/hono/package.json': '{}',
      'src/index.ts': "import 'envfile/config';\nimport { Hono } from 'hono';\nexport default new Hono();\n", 'scripts/ping.ts': "import { io } from 'sockets-client';\nio();\n",
    });
    expect(found('undeclaredPackage')).toEqual(['src/index.ts:1 confirmed']);
    expect(found('undeclaredInScript')).toEqual(['scripts/ping.ts:1 probable']);
  });

  it('encuentra lo que un monorepo instala en la carpeta de arriba', () => {
    write({ 'node_modules/envfile/package.json': '{}', 'packages/api/package.json': dependencies('hono'), 'packages/api/src/index.ts': "import 'envfile/config';\n", 'packages/api/package-lock.json': '{}' });
    root = path.join(root, 'packages/api');
    expect(found('undeclaredPackage')).toEqual([]);
    root = path.resolve(root, '../..');
  });

  it('un intervalo en un programa de Node no habla de desmontar nada', () => {
    write({ 'src/simulator.ts': 'export function start(tick: () => void) {\n  setInterval(tick, 1000);\n}\n' });
    expect([found('timerLeak'), found('openInterval')]).toEqual([[], ['src/simulator.ts:2 suggestion']]);
  });
});
