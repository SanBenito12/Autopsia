import { Project } from 'ts-morph';
import { describe, expect, it } from 'vitest';
import { blocks, confidenceOf, confidenceOfFact, needsReview, severityFor } from '../src/domain/confidence';
import { CodeFactKind, Violation } from '../src/domain/types';
import { collectCodeFacts } from '../src/infrastructure/quality';

const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { jsx: 4, strict: true, target: 99 } });
let counter = 0;

/** Analiza el último archivo; los anteriores están en la misma carpeta y se pueden importar. */
function factsOf(...files: [name: string, code: string][]) {
  const folder = `/case${counter++}`;
  const sources = files.map(([name, code]) => project.createSourceFile(`${folder}/${name}`, code));
  return collectCodeFacts(sources[sources.length - 1], {}, { react: true });
}
const kindsOf = (code: string, ...others: [string, string][]): CodeFactKind[] =>
  factsOf(...others, ['Case.tsx', code]).map((fact) => fact.kind);

describe('promesas que no pueden fallar', () => {
  const API = `export interface Repo { find(id: string): Promise<string | null> }`;
  const SAFE_IMPL = `import { Repo } from './repo'; declare const http: { get(id: string): Promise<string> };
    export class HttpRepo implements Repo { async find(id: string) { try { return await http.get(id); } catch { return null; } } }`;
  const RISKY_IMPL = SAFE_IMPL.replace('try { return await http.get(id); } catch { return null; }', 'return await http.get(id);');
  const CALLER = `import { Repo } from './repo'; declare const repo: Repo; export function open() { repo.find('1'); }`;

  it('sigue la interfaz hasta la clase que la cumple', () => {
    expect(kindsOf(CALLER, ['repo.ts', API], ['http.ts', SAFE_IMPL])).not.toContain('floating-promise');
    expect(kindsOf(CALLER, ['repo.ts', API], ['http.ts', RISKY_IMPL])).toContain('floating-promise');
  });

  it('sin ninguna implementación a la vista no afirma que sea segura', () => {
    expect(kindsOf(CALLER, ['repo.ts', API])).toContain('floating-promise');
  });

  it('sigue lo que devuelve un hook', () => {
    const hook = (body: string) => `declare const send: () => Promise<void>; declare function useCallback<T>(fn: T, deps: unknown[]): T;
      export function useForm() { const submit = useCallback(async () => { ${body} }, []); return { submit }; }`;
    const screen = `import { useForm } from './form'; export function Screen() { const { submit } = useForm(); const form = useForm(); const press = () => { submit(); form.submit(); }; return <b onClick={press} />; }`;
    expect(kindsOf(screen, ['form.ts', hook('try { await send(); } catch (error) { console.error(error); }')])).not.toContain('floating-promise');
    expect(kindsOf(screen, ['form.ts', hook('await send();')]).filter((kind) => kind === 'floating-promise')).toHaveLength(2);
  });

  it.each([
    ['return sin await dentro del try', `async function run() { try { return send(); } catch { return; } } export const go = () => { run(); };`],
    ['un catch que vuelve a lanzar', `async function run() { try { await send(); } catch (error) { throw error; } } export const go = () => { run(); };`],
    ['.catch que vuelve a lanzar', `export const go = () => { send().catch((error) => { throw error; }); };`],
    ['Promise.all con una que falla', `export const go = () => { Promise.all([send(), Promise.resolve()]); };`],
    ['new Promise que usa reject', `const run = () => new Promise<void>((resolve, reject) => { reject(new Error('x')); }); export const go = () => { run(); };`],
    ['una petición guardada que puede fallar', `const ref: { current: Promise<void> | null } = { current: null }; async function run() { ref.current = send(); return ref.current; } export const go = () => { run(); };`],
    ['finally que lanza otra que puede fallar', `export const go = () => { send().catch(() => 0).finally(() => send()); };`],
    ['finally sin tipos sobre una que falla', `declare const setBusy: any; export const go = () => { send().finally(() => setBusy(null)); };`],
    ['then sobre una que falla', `export const go = () => { send().then(() => 1); };`],
  ])('avisa: %s', (_, code) => {
    expect(kindsOf(`declare function send(): Promise<void>; ${code}`)).toContain('floating-promise');
  });

  it.each([
    ['try/catch completo', `async function run() { try { await send(); } catch { return; } } export const go = () => { run(); };`],
    ['una función que llama a otra segura', `async function inner() { try { await send(); } catch { return; } } async function run() { await inner(); } export const go = () => { run(); };`],
    ['recursión protegida', `async function poll(n: number): Promise<void> { try { await send(); } catch { return; } if (n > 0) await poll(n - 1); } export const go = () => { poll(3); };`],
    ['una petición en curso guardada en un ref', `const ref: { current: Promise<void> | null } = { current: null }; async function load() { try { await send(); } catch { return; } } async function run() { if (ref.current) return ref.current; const request = load().finally(() => { ref.current = null; }); ref.current = request; return request; } export const go = () => { run(); };`],
    ['un finally de una librería sin instalar', `import { useState } from 'react'; export function useMove() { const [, setBusy] = useState(null); return () => { send().catch(() => 0).finally(() => setBusy(null)); }; }`],
    ['el arranque de un programa', `async function main() { await send(); } main();`],
    ['allSettled', `export const go = () => { Promise.allSettled([send()]).then(() => 1); };`],
    ['una espera con temporizador', `const wait = () => new Promise<void>((resolve) => { setTimeout(resolve, 1); }); export const go = () => { wait(); };`],
    ['una librería que entrega por callback', `declare function pick(options: object, done: (file: string) => void): Promise<string>; export const go = () => { pick({}, (file) => { console.info(file); }); };`],
    ['un método que puede no devolver promesa', `declare const socket: { join(room: string): Promise<void> | void }; export const go = () => { socket.join('a'); };`],
  ])('no avisa: %s', (_, code) => {
    expect(kindsOf(`declare function send(): Promise<void>; ${code}`)).not.toContain('floating-promise');
  });

  it('un estado de carga no se queda colgado si lo que espera no puede fallar', () => {
    const screen = (body: string) => `declare function send(): Promise<void>; declare function setLoading(on: boolean): void;
      async function save() { ${body} } export async function run() { setLoading(true); await save(); setLoading(false); }`;
    expect(kindsOf(screen('try { await send(); } catch { return; }'))).not.toContain('stuck-loading');
    expect(kindsOf(screen('await send();'))).toContain('stuck-loading');
  });
});

describe('avisos que antes eran falsos', () => {
  it('una función llamada use… que no usa hooks no es un hook', () => {
    const screen = (body: string) => `declare function useState<T>(value: T): [T, (value: T) => void]; const usePassword = () => { ${body} };
      export function Lock({ ok }: { ok: boolean }) { if (!ok) { usePassword(); } return <b>{'x'}</b>; }`;
    expect(kindsOf(screen('console.info(1);'))).not.toContain('conditional-hook');
    expect(kindsOf(screen('useState(1);'))).toContain('conditional-hook');
  });

  it('un hueco para componentes no es un número', () => {
    const row = (type: string) => `type Slot = { type: string } | string | number | null | undefined; export const Row = ({ icon }: { icon?: ${type} }) => <b>{icon && <i>{'x'}</i>}</b>;`;
    expect(kindsOf(row('Slot'))).not.toContain('leaked-render');
    expect(kindsOf(row('number'))).toContain('leaked-render');
  });

  it('la posición es la única key posible en casillas y párrafos', () => {
    const list = (type: string) => `export const List = ({ rows }: { rows: ${type}[] }) => <b>{rows.map((row, i) => <i key={i}>{String(row)}</i>)}</b>;`;
    expect(kindsOf(list('string'))).not.toContain('index-key');
    expect(kindsOf(list('{ idStation: string }'))).toContain('index-key');
  });

  it('cerrar o borrar algo que ya no se usa puede fallar en silencio', () => {
    const run = (statement: string) => `declare const reader: { cancel(): Promise<void>; read(): Promise<void> }; export async function stop() { ${statement} }`;
    expect(kindsOf(run('await reader.cancel().catch(() => {});'))).not.toContain('silent-catch');
    expect(kindsOf(run('try { await reader.cancel(); } catch {}'))).not.toContain('silent-catch');
    expect(kindsOf(run('await reader.read().catch(() => {});'))).toContain('silent-catch');
    expect(kindsOf(run('try { await reader.read(); await reader.cancel(); } catch {}'))).toContain('silent-catch');
  });

  it('JSON.parse está a salvo si lo atiende quien llama', () => {
    const code = (caller: string, scope = '') => `${scope} function read(text: string) { return JSON.parse(text); } export function load(text: string) { ${caller} }`;
    expect(kindsOf(code('try { return read(text); } catch { return null; }'))).not.toContain('unsafe-json-parse');
    expect(kindsOf(code('return read(text);'))).toContain('unsafe-json-parse');
    expect(kindsOf(code('try { return read(text); } catch { return null; }', 'export'))).toContain('unsafe-json-parse');
  });

  it('dos respuestas solo compiten si lo que se pide cambia', () => {
    const effect = (deps: string) => `declare function useEffect(run: () => void, deps: unknown[]): void; declare function setUser(name: string): void; declare const repo: { find(id: string): Promise<string> }; declare const id: string;
      export function useUser() { useEffect(() => { repo.find(id).then(setUser); }, [${deps}]); }`;
    expect(kindsOf(effect('repo'))).not.toContain('async-effect-race');
    expect(kindsOf(effect('repo, id'))).toContain('async-effect-race');
  });
});

describe('certeza de cada hallazgo', () => {
  const certainty = (code: string, kind: CodeFactKind) => {
    const fact = factsOf(['Case.tsx', code]).find((found) => found.kind === kind);
    return fact && confidenceOfFact(fact);
  };
  const EFFECT = 'declare function useEffect(run: () => void, deps: unknown[]): void;';

  it('distingue un intervalo que se acumula de una espera que termina sola', () => {
    expect(certainty(`${EFFECT} export function useTick() { useEffect(() => { setInterval(() => {}, 9); }, []); }`, 'timer-leak')).toBe('confirmed');
    expect(certainty(`${EFFECT} export function useTick() { useEffect(() => { setTimeout(() => {}, 9); }, []); }`, 'timer-leak')).toBe('suggestion');
  });

  it('filter con async siempre falla; forEach con async, depende', () => {
    expect(certainty(`export const f = (xs: number[]) => xs.filter(async (x) => { await x; return false; });`, 'async-iterator')).toBe('confirmed');
    expect(certainty(`export const f = (xs: number[]) => xs.forEach(async (x) => { await x; });`, 'async-iterator')).toBe('probable');
  });

  it('un dato de la petición sin revisar dentro del SQL es seguro un fallo', () => {
    const route = (check: string) => `declare const db: { query(text: string): void }; declare const req: { query: { id: string } };
      export function find() { ${check} db.query(\`select * from users where id = \${req.query.id}\`); }`;
    expect(certainty(route(''), 'sql-injection')).toBe('confirmed');
    expect(certainty(route('if (!/^\\d+$/.test(req.query.id)) return;'), 'sql-injection')).toBe('probable');
  });

  const violation = (data: Partial<Violation>): Violation => ({ rule: 'bug-risk', severity: 'warning', file: 'a.ts', message: '', ...data });

  it('solo frena lo confirmado o lo que el equipo puso como error', () => {
    expect(blocks(violation({ confidence: 'confirmed' }))).toBe(true);
    expect(blocks(violation({ confidence: 'confirmed', suppressed: true }))).toBe(false);
    expect(blocks(violation({ confidence: 'probable' }))).toBe(false);
    expect(blocks(violation({ confidence: 'suggestion', severity: 'error' }))).toBe(true);
    expect(severityFor('security', 'error', 'probable')).toBe('warning');
    expect(severityFor('security', 'error', 'confirmed')).toBe('error');
    expect(severityFor('clean-code', 'error', 'suggestion')).toBe('error');
    expect(severityFor('bug-risk', 'warning', 'confirmed')).toBe('warning');
  });

  it('un posible fallo pide revisión; lo que hoy funciona, no', () => {
    const cycle = (code: 'rule.cycle' | 'rule.moduleCycle') => violation({ rule: 'circular-deps', confidence: 'probable', diagnostic: { message: { code, params: {} } } });
    expect(needsReview(violation({ rule: 'security', confidence: 'probable' }))).toBe(true);
    expect(needsReview(violation({ confidence: 'probable' }))).toBe(true);
    expect(needsReview(cycle('rule.moduleCycle'))).toBe(true);
    expect(needsReview(cycle('rule.cycle'))).toBe(false);
    expect(needsReview(violation({ rule: 'test-quality', confidence: 'probable' }))).toBe(false);
    expect(needsReview(violation({ confidence: 'suggestion' }))).toBe(false);
    expect(needsReview(violation({ confidence: 'confirmed' }))).toBe(false);
  });

  it('un reporte antiguo conserva su sentido', () => {
    expect(confidenceOf(violation({ severity: 'error' }))).toBe('confirmed');
    expect(confidenceOf(violation({}))).toBe('probable');
  });
});
