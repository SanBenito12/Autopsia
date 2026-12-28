import { describe, it } from 'vitest';
import { Case, check } from './helpers/cases';

/** Fallas que compilan y no dan error: el resultado simplemente no llega. */
describe('resultados que se pierden', () => {
  const allowed = 'async function allowed(id: string): Promise<boolean> { return id.length > 3; }';
  const cases: Case[] = [
    { code: 'promiseCondition', certainty: 'confirmed', head: allowed,
      bad: "export const run = (id: string) => { if (allowed(id)) return 'ok'; return 'no'; };",
      good: ["export const run = async (id: string) => { if (await allowed(id)) return 'ok'; return 'no'; };"] },
    { code: 'promiseCondition', certainty: 'confirmed', head: allowed,
      bad: "export const run = (id: string) => { const ok = allowed(id); return ok ? 'ok' : 'no'; };",
      good: [
        "const pending = new Map<string, Promise<boolean>>(); export const run = (id: string) => { const old = pending.get(id); if (old) return old; return allowed(id); };",
        "let last: Promise<boolean> | null = null; export const run = (id: string) => { if (!last) last = allowed(id); return last; };",
      ] },
    { code: 'promiseCondition', certainty: 'confirmed', head: "import bcrypt from 'bcrypt';",
      bad: 'export const run = (a: string, b: string) => { const isValid = bcrypt.compare(a, b); if (!isValid) throw new Error(); };',
      good: ['export const run = async (a: string, b: string) => { const isValid = await bcrypt.compare(a, b); if (!isValid) throw new Error(); };'] },
    { code: 'skippedPause', certainty: 'confirmed', head: 'const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });',
      bad: 'export async function retry(send: () => Promise<boolean>) { while (!(await send())) { wait(500); } }',
      good: ['export async function retry(send: () => Promise<boolean>) { while (!(await send())) { await wait(500); } }'] },
    { code: 'blankCallback', certainty: 'confirmed',
      bad: 'export const names = (users: { name: string }[]) => { const list = users.map((user) => { user.name.trim(); }); return list; };',
      good: [
        'export const names = (users: { name: string }[]) => { const list = users.map((user) => { return user.name.trim(); }); return list; };',
        'export const names = async (users: { save(): Promise<void> }[]) => { await Promise.all(users.map(async (user) => { await user.save(); })); };',
      ] },
    { code: 'textSort', certainty: 'probable',
      bad: 'export const order = (prices: number[]) => [...prices].sort();',
      good: ['export const order = (prices: number[]) => [...prices].sort((a, b) => a - b);', 'export const order = (names: string[]) => [...names].sort();'] },
    { code: 'pastTheEnd', certainty: 'probable',
      bad: 'export const sum = (items: number[]) => { let t = 0; for (let i = 0; i <= items.length; i++) { t += items[i]; } return t; };',
      good: [
        'export const sum = (items: number[]) => { let t = 0; for (let i = 0; i < items.length; i++) { t += items[i]; } return t; };',
        'export const sum = (items: number[]) => { let t = 0; for (let i = 0; i <= items.length; i++) { if (i === items.length) t += 1; else t += items[i]; } return t; };',
      ] },
    { code: 'unwatchedReturn', certainty: 'probable', head: 'declare function send(id: string): Promise<string>; declare function renew(): Promise<void>;',
      bad: "export async function safe(id: string) { try { return send(id); } catch { return 'nada'; } }",
      good: [
        "export async function safe(id: string) { try { return await send(id); } catch { return 'nada'; } }",
        // El catch es para la renovación: con await, un fallo del reintento también cerraría la sesión.
        "export async function safe(id: string) { try { await renew(); return send(id); } catch { return 'nada'; } }",
      ] },
    { code: 'unthrownError', certainty: 'confirmed',
      bad: "export const need = (id: string) => { if (!id) new Error('falta'); return id; };",
      good: ["export const need = (id: string) => { if (!id) throw new Error('falta'); return id; };", "export const need = (id: string) => { const error = new Error('falta'); return id ? id : error; };"] },
    { code: 'awaitedList', certainty: 'confirmed', head: 'declare function load(id: string): Promise<string>;',
      bad: "export const both = async () => { await [load('a'), load('b')]; };",
      good: ["export const both = async () => { await Promise.all([load('a'), load('b')]); };", "export const both = async () => { for await (const one of [load('a'), load('b')]) { one.trim(); } };"] },
    { code: 'resultCondition', certainty: 'confirmed', head: 'declare const schema: { safeParse(value: unknown): { success: boolean } };',
      bad: "export const isValid = (id: string) => { if (!schema.safeParse(id)) return 'no'; return 'ok'; };",
      good: ["export const isValid = (id: string) => { if (!schema.safeParse(id).success) return 'no'; return 'ok'; };"] },
  ];
  it.each(cases)('$code: $bad', (entry) => check('src/any.ts', ['bcrypt'], entry));

  it.each<Case>([
    { code: 'lostResponse', certainty: 'confirmed', head: "import { Hono } from 'hono'; export const app = new Hono();",
      bad: "app.get('/users', async (c) => { c.json({ ok: true }); });", good: ["app.get('/users', async (c) => { return c.json({ ok: true }); });", "app.get('/users', (c) => c.json({ ok: true }));"] },
    { code: 'swallowedRedirect', certainty: 'confirmed', head: "import { redirect } from 'next/navigation'; declare function save(): Promise<void>;",
      bad: "export async function create() { try { await save(); redirect('/ok'); } catch { return 'error'; } }",
      good: ["export async function create() { try { await save(); } catch { return 'error'; } redirect('/ok'); }", "export async function create() { try { await save(); redirect('/ok'); } catch (error) { throw error; } }"] },
  ])('$code: $bad', (entry) => check('src/any.ts', ['hono', 'next', 'react'], entry));
});

describe('datos en peligro', () => {
  const prisma = "import { PrismaClient } from '@prisma/client'; const prisma = new PrismaClient();";
  const drizzle = "import { drizzle } from 'drizzle-orm/node-postgres'; import { users } from './schema'; const config = { db: drizzle('x') };";
  it.each<Case>([
    { code: 'wholeTable', certainty: 'probable', head: prisma,
      bad: 'export const remove = async () => { await prisma.session.deleteMany({}); };',
      good: ['export const remove = async (id: string) => { await prisma.session.deleteMany({ where: { id } }); };', 'export const resetDatabase = async () => { await prisma.session.deleteMany({}); };'] },
    { code: 'wholeTable', certainty: 'probable', head: drizzle,
      bad: "export const rename = async (name: string) => { await config.db\n  .update(users)\n  .set({ name }); };",
      good: ["export const rename = async (name: string, same: any) => { await config.db\n  .update(users)\n  .set({ name })\n  .where(same); };", 'export const rename = (name: string) => { const query = config.db.update(users).set({ name }); return { query }; };'] },
    { code: 'wholeTable', certainty: 'probable', head: 'declare const client: { query(text: string, values?: unknown[]): Promise<void> };',
      bad: "export const remove = () => client.query('DELETE FROM sessions');", good: ["export const remove = (id: string) => client.query('DELETE FROM sessions WHERE id = $1', [id]);"] },
    { code: 'outsideTransaction', certainty: 'probable', head: prisma,
      bad: 'export const pay = (id: string) => prisma.$transaction(async (tx) => { await tx.order.delete({ where: { id } }); await prisma.stock.delete({ where: { id } }); });',
      good: ['export const pay = (id: string) => prisma.$transaction(async (tx) => { await tx.order.delete({ where: { id } }); await prisma.stock.findMany(); });'] },
  ])('$code: $bad', (entry) => check('src/any.ts', ['@prisma/client', 'drizzle-orm'], entry));
});

describe('React', () => {
  const head = "import { useCallback, useEffect, useState } from 'react';";
  it.each<Case>([
    { code: 'staleState', certainty: 'confirmed', head,
      bad: 'export function Clock() { const [n, setN] = useState(0); useEffect(() => { const t = setInterval(() => { setN(n + 1); }, 1000); return () => clearInterval(t); }, []); return <p>{n}</p>; }',
      good: [
        'export function Clock() { const [n, setN] = useState(0); useEffect(() => { const t = setInterval(() => { setN((old) => old + 1); }, 1000); return () => clearInterval(t); }, []); return <p>{n}</p>; }',
        'export function Clock() { const [now, setNow] = useState(0); useEffect(() => { const t = setInterval(() => { setNow(Date.now()); }, 1000); return () => clearInterval(t); }, []); return <p>{now}</p>; }',
      ] },
    { code: 'missingDependency', certainty: 'probable', head,
      bad: "export function useTheme() { const [mode, setMode] = useState('dark'); return useCallback(() => { setMode(mode === 'dark' ? 'light' : 'dark'); }, []); }",
      good: [
        "export function useTheme() { const [mode, setMode] = useState('dark'); return useCallback(() => { setMode(mode === 'dark' ? 'light' : 'dark'); }, [mode]); }",
        "export function useTheme() { const [mode, setMode] = useState('dark'); return { mode, toggle: useCallback(() => { setMode((mode) => mode === 'dark' ? 'light' : 'dark'); }, []) }; }",
        "export function useUser() { const [user] = useState({ id: 1 }); return useCallback(() => user.id, [user.id]); }",
      ] },
    { code: 'mutatedState', certainty: 'confirmed', head,
      bad: "export function Form() { const [data, setData] = useState({ name: '' }); return <input value={data.name} onChange={(e) => setData((old) => { old.name = e.target.value; return old; })} />; }",
      good: ["export function Form() { const [data, setData] = useState({ name: '' }); return <input value={data.name} onChange={(e) => setData((old) => { const next = { ...old }; next.name = e.target.value; return next; })} />; }"] },
    { code: 'stateInRender', certainty: 'confirmed', head,
      bad: 'export function Total({ a }: { a: number }) { const [t, setT] = useState(0); setT(a * 2); return <p>{t}</p>; }',
      good: ['export function Total({ a }: { a: number }) { const [t, setT] = useState(a); if (t !== a) { setT(a); } return <p>{t}</p>; }'] },
    { code: 'nestedComponent', certainty: 'probable', head,
      bad: "export function Page() { const Field = () => <input defaultValue=\"\" />; return <div><Field /></div>; }",
      good: ['const Field = () => <input defaultValue="" />; export function Page() { return <div><Field /></div>; }'] },
    { code: 'randomKey', certainty: 'probable', head,
      bad: 'export const Rows = ({ rows }: { rows: string[] }) => <ul>{rows.map((row) => <li key={Math.random()}>{row}</li>)}</ul>;',
      good: ['export const Rows = ({ rows }: { rows: string[] }) => <ul>{rows.map((row) => <li key={row}>{row}</li>)}</ul>;'] },
    { code: 'repeatedKey', certainty: 'confirmed', head,
      bad: 'export const Rows = ({ rows }: { rows: string[] }) => <ul>{rows.map((row) => <li key="fila">{row}</li>)}</ul>;',
      good: ['export const Rows = ({ rows }: { rows: string[] }) => <ul>{rows.map((row) => <li key={`fila-${row}`}>{row}</li>)}</ul>;', 'export const One = () => <ul><li key="fila">a</li></ul>;'] },
    { code: 'uncalledHandler', certainty: 'confirmed', head: 'declare const navigation: { goBack(): void };',
      bad: 'export const Back = () => <button onClick={() => navigation.goBack}>Volver</button>;',
      good: ['export const Back = () => <button onClick={() => navigation.goBack()}>Volver</button>;', 'export const Back = () => <button onClick={navigation.goBack}>Volver</button>;'] },
    { code: 'ignoredHandler', certainty: 'probable', head,
      bad: 'export function Action({ label, onPress }: { label: string; onPress: () => void }) { return <p>{label}</p>; }',
      good: ['export function Action({ label, onPress }: { label: string; onPress: () => void }) { return <button onClick={onPress}>{label}</button>; }', 'export function Action({ onPress, ...rest }: { onPress: () => void; title: string }) { return <p {...rest} />; }'] },
    { code: 'frozenInput', certainty: 'probable', head,
      bad: "export function Search() { const [text] = useState(''); return <input value={text} />; }",
      good: ["export function Search() { const [text] = useState(''); return <input value={text} readOnly />; }", 'export const Send = () => <input type="submit" value="Enviar" />;', 'export const Any = (props: any) => <input value="x" {...props} />;'] },
    { code: 'frozenInput', certainty: 'probable', head: 'const Field = (props: { value: string; onChangeText?: (text: string) => void }) => <p>{props.value}</p>;',
      bad: 'export const Code = ({ code }: { code: string }) => <Field value={code} />;',
      good: ['export const Code = ({ code, save }: { code: string; save: (text: string) => void }) => <Field value={code} onChangeText={save} />;'] },
    { code: 'submitReload', certainty: 'confirmed', head,
      bad: 'export function Login({ send }: { send: () => void }) { const submit = () => { send(); }; return <form onSubmit={submit}><button type="submit">Entrar</button></form>; }',
      good: [
        'export function Login({ send }: { send: () => void }) { const submit = (e: { preventDefault(): void }) => { e.preventDefault(); send(); }; return <form onSubmit={submit}><button type="submit">Entrar</button></form>; }',
        'export function Login({ handle }: { handle: (e: unknown) => void }) { return <form onSubmit={(e) => { handle(e); }}><button type="submit">Entrar</button></form>; }',
      ] },
  ])('$code: $bad', (entry) => check('src/Any.tsx', ['react', 'react-dom'], entry));

  it('en React Native, una imagen de internet sin tamaño no se ve', () => {
    check('src/Any.tsx', ['react', 'react-native'], { code: 'sizelessImage', certainty: 'confirmed', head: "import { Image } from 'react-native';",
      bad: 'export const Photo = ({ url }: { url: string }) => <Image source={{ uri: url }} />;',
      good: ['export const Photo = ({ url }: { url: string }) => <Image source={{ uri: url }} style={{ width: 40, height: 40 }} />;'] });
  });
});
