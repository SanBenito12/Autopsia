import { Project } from 'ts-morph';
import { describe, expect, it } from 'vitest';
import { CodeFactKind, QualityLimits } from '../src/domain/types';
import { collectCodeFacts, FactContext } from '../src/infrastructure/quality';

const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { allowJs: true, jsx: 4, strict: true, target: 99 } });
let counter = 0;

function kinds(code: string, options: { file?: string; limits?: QualityLimits; context?: Partial<FactContext> } = {}): CodeFactKind[] {
  const sf = project.createSourceFile(`/case${counter++}/${options.file ?? 'Case.tsx'}`, code);
  return collectCodeFacts(sf, options.limits, { react: true, ...options.context }).map((fact) => fact.kind);
}
const has = (kind: CodeFactKind, code: string, options?: Parameters<typeof kinds>[1]) => kinds(code, options).includes(kind);

/** [comprobación, código que debe reportarse, código correcto equivalente] */
const cases: [CodeFactKind, string, string][] = [
  ['conditional-hook',
    `export function A({ open }: { open: boolean }) { if (!open) return null; const [x] = useState(1); return <b>{x}</b>; }`,
    `export function A({ open }: { open: boolean }) { const [x] = useState(1); if (!open) return null; return <b>{x}</b>; }`],
  ['conditional-hook',
    `export function useA(on: boolean) { if (on) { useEffect(() => {}, []); } }`,
    `export function useA(on: boolean) { useEffect(() => { if (on) start(); }, [on]); return useMemo(() => 1, []); }`],
  ['conditional-hook',
    `export function A({ ids }: { ids: string[] }) { return <>{ids.map((id) => { const v = useThing(id); return <b key={id}>{v}</b>; })}</>; }`,
    `const useCases = { get: () => 1 }; export function A() { const run = () => useCases.get(); return <b onClick={run} />; }`],
  ['endless-effect',
    `export function useA() { const [n, setN] = useState(0); useEffect(() => { setN(n + 1); }); }`,
    `export function useA(v: number) { const [n, setN] = useState(0); useEffect(() => { if (n !== v) setN(v); }); useEffect(() => { setN(1); }, []); }`],
  ['missing-key',
    `export const A = ({ xs }: { xs: string[] }) => <ul>{xs.map((x) => <li>{x}</li>)}</ul>;`,
    `export const A = ({ xs, ...p }: { xs: string[] }) => <ul>{xs.map((x) => <li key={x}>{x}</li>)}{React.Children.map(xs, (x) => <b>{x}</b>)}</ul>;`],
  ['index-key',
    `export const A = ({ xs }: { xs: { id: string }[] }) => <ul>{xs.map((x, i) => <li key={i}>{x.id}</li>)}</ul>;`,
    `export const A = () => <ul>{['a', 'b'].map((x, i) => <li key={i}>{x}</li>)}{Array.from({ length: 3 }).map((_, i) => <i key={i} />)}</ul>;`],
  ['leaked-render',
    `export const A = ({ n }: { n: number }) => <div>{n && <b />}</div>;`,
    `export const A = ({ n, ok }: { n: number; ok: boolean }) => <div>{n > 0 && <b />}{ok && <b />}</div>;`],
  ['floating-promise',
    `declare const api: { put(): Promise<void> }; async function save(): Promise<void> { await api.put(); } export function run() { save(); }`,
    `async function save(): Promise<void> { await Promise.resolve(); } export async function run() { void save(); save().catch(console.error); await save(); }`],
  ['floating-promise',
    `declare function save(): Promise<void>; export function run() { save().then(() => 1); }`,
    `async function load() { try { await Promise.resolve(); } catch (e) { console.error(e); } } export function run() { load(); }`],
  ['async-iterator',
    `export const run = (xs: string[]) => xs.forEach(async (x) => { await send(x); });`,
    `export const run = (xs: string[]) => Promise.all(xs.map(async (x) => { await send(x); }));`],
  ['async-promise-executor',
    `export const run = () => new Promise(async (ok) => { ok(await load()); });`,
    `export const run = () => new Promise((ok) => setTimeout(ok, 1));`],
  ['mutated-state',
    `export function useA() { const [xs, setXs] = useState<string[]>([]); return () => { xs.push('a'); setXs(xs); }; }`,
    `export function useA() { const [xs, setXs] = useState<string[]>([]); return () => { const next = [...xs]; next.push('a'); setXs(next); }; }`],
  ['mutated-state',
    `export function useA() { const [user] = useState({ name: '' }); return () => { user.name = 'x'; }; }`,
    `export function useA() { const user = useRef({ name: '' }); return () => { user.current.name = 'x'; }; }`],
  ['assignment-condition', `export function f(a: number, b: number) { if (a = b) return 1; return 2; }`, `export function f(a: number, b: number) { if (a === b) return 1; return 2; }`],
  ['unsafe-html',
    `export const A = ({ html }: { html: string }) => <div dangerouslySetInnerHTML={{ __html: html }} />;`,
    `export const A = ({ html }: { html: string }) => <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;`],
  ['unsafe-html',
    `export function f(el: HTMLElement, name: string) { el.innerHTML = \`<b>\${name}</b>\`; }`,
    `export function f(el: HTMLElement, n: number) { el.innerHTML = \`<b>\${n}</b>\`; el.textContent = 'x'; }`],
  ['dynamic-code', `export const f = (s: string) => eval(s);`, `export const f = () => setTimeout(() => 1, 5);`],
  ['web-token-storage', `localStorage.setItem('accessToken', value);`, `localStorage.setItem('theme', value);`],
  ['public-secret-env', `export const k = process.env.NEXT_PUBLIC_STRIPE_SECRET;`, `export const k = process.env.NEXT_PUBLIC_API_URL; export const s = process.env.STRIPE_SECRET;`],
  ['open-post-message', `window.parent.postMessage({ a: 1 }, '*');`, `window.parent.postMessage({ a: 1 }, 'https://app.example.com');`],
  ['weak-random', `const sessionToken = Math.random().toString(36);`, `const angle = Math.random() * 360;`],
  ['explicit-any', `export const f = (x: any) => x;`, `export type Args<T extends (...a: any[]) => unknown> = Parameters<T>; export const f = (x: unknown) => x;`],
  ['ts-suppression', `// @ts-ignore\nexport const a: number = 'x';`, `// @ts-expect-error -- la librería tipa mal este valor\nexport const a: number = 'x';`],
  ['too-many-params', `export function f(a: 1, b: 2, c: 3, d: 4, e: 5) { return a; }`, `export class S { constructor(private a: 1, private b: 2, private c: 3, private d: 4, private e: 5) {} }`],
  ['unsafe-json-parse',
    `export function f(s: string) { try { g(); } catch { return JSON.parse(s); } }`,
    `export function f(s: string) { try { return JSON.parse(s); } catch { return null; } } export const copy = (o: object) => JSON.parse(JSON.stringify(o));`],
  ['stuck-loading',
    `export async function f() { setLoading(true); await load(); setLoading(false); }`,
    `export async function f() { setLoading(true); try { await load(); } finally { setLoading(false); } }`],
  ['stuck-loading',
    `export async function f() { try { setIsLoading(true); await load(); setIsLoading(false); } catch (e) { show(e); } }`,
    `export async function f() { setIsLoading(true); try { await load(); } catch (e) { show(e); } setIsLoading(false); }`],
  ['cleartext-http', `export const url = 'http://api.example.com';`, `export const isWeb = (u: string) => u.startsWith('http://');`],
];

describe('comprobaciones de código: detectan el problema y respetan la versión correcta', () => {
  it.each(cases)('%s (caso %#)', (kind, bad, good) => {
    expect(kinds(bad)).toContain(kind);
    expect(kinds(good)).not.toContain(kind);
  });
});

describe('clean-code: tamaño y complejidad', () => {
  const statements = (n: number) => Array.from({ length: n }, (_, i) => `  log(${i});`).join('\n');

  it('cuenta líneas de código, no comentarios ni funciones declarativas', () => {
    expect(has('function-size', `export function f() {\n${statements(70)}\n}`)).toBe(true);
    expect(has('function-size', `export function f() {\n${statements(40)}\n${'  // nota\n\n'.repeat(40)}}`)).toBe(false);
    expect(has('function-size', `export const data = () => [\n${'  { id: 1 },\n'.repeat(90)}];`)).toBe(false);
  });

  it('mide la complejidad cognitiva penalizando el anidamiento', () => {
    // 1 + 2 + 3 + 4 + 5 = 15: justo en el límite; una rama más lo supera.
    const nested = (extra: string) => `export function f(a: boolean) { if (a) { for (;;) { while (a) { if (a) { if (a) { g(); } } } } } ${extra} }`;
    expect(has('cognitive-complexity', nested(''))).toBe(false);
    expect(has('cognitive-complexity', nested('if (a) g();'))).toBe(true);
    expect(has('deep-nesting', nested(''))).toBe(true);
    expect(has('deep-nesting', nested(''), { limits: { nestingDepth: 5 } })).toBe(false);
  });

  it('un switch plano o una cadena else if no son anidamiento', () => {
    const chain = Array.from({ length: 6 }, (_, i) => `if (n === ${i}) g();`).join(' else ');
    expect(has('deep-nesting', `export function f(n: number) { ${chain} }`)).toBe(false);
  });
});

describe('plataforma', () => {
  const form = `export function LoginModal() { console.log(1); return <View><TextInput /><TextInput /></View>; }`;

  it('no pide componentes móviles a una web ni limpia la consola de una CLI', () => {
    const file = 'LoginModal.tsx';
    expect(kinds(form, { file })).toEqual(expect.arrayContaining(['missing-keyboard-avoiding', 'console-in-prod']));
    const web = kinds(form, { file, context: { platform: 'web' } });
    expect(web).toContain('console-in-web');
    expect(web).not.toContain('missing-keyboard-avoiding');
    expect(kinds(form, { file, context: { platform: 'node' } })).toEqual([]);
  });

  it('no aplica las reglas de React a otros frameworks', () => {
    const vue = `export function useA(on: boolean) { if (on) { useFetch('/a'); } }`;
    expect(has('conditional-hook', vue)).toBe(true);
    expect(has('conditional-hook', vue, { context: { react: false } })).toBe(false);
  });
});
