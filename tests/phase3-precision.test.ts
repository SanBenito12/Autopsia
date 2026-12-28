import { describe, expect, it } from 'vitest';
import { Project } from 'ts-morph';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { collectCodeFacts } from '../src/infrastructure/quality';
import { scanProject, compareReports, present, affectedByLayer } from '../src/api';
import { applyBaseline, createBaseline } from '../src/domain/baseline';
import { githubSummary } from '../src/presentation/github';

function facts(code: string) {
  const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { noLib: true } });
  const source = project.createSourceFile('Screen.tsx', code);
  return collectCodeFacts(source).map(({ kind, line }) => [kind, line]);
}

it('matches timer handles by scope, including refs, and ignores comments and shadowed functions', () => {
  const code = [
    'useEffect(() => { const id = setInterval(tick, 50); return () => clearInterval(id); }, []);',
    'useEffect(() => { const id = setInterval(tick, 50); return () => clearInterval(other); }, []);',
    'useEffect(() => { const id = setInterval(tick, 50); /* clearInterval(id) */ }, []);',
    'useLayoutEffect(() => { ref.current = window.setInterval(tick, 50); return () => window.clearInterval(ref.current); }, []);',
    'useEffect(() => { const id = setInterval(tick, 50); return () => { const id = other; clearInterval(id); }; }, []);',
    'function custom(setInterval: Function) { setInterval(tick); }',
    'useEffect(() => { const id = setTimeout(tick, 10); return () => clearTimeout(id); });',
    'useEffect(() => { const id = setInterval(tick, 50); function dispose() { clearInterval(id); } }, []);',
    'useEffect(() => { const id = setInterval(tick, 50); const dispose = () => clearInterval(id); return dispose; }, []);',
  ].join('\n');
  expect(facts(code).filter(([k]) => k === 'timer-leak')).toEqual([2, 3, 5, 8].map((n) => ['timer-leak', n]));
});

it('checks subscriptions once in their owning effect, including concise returns', () => {
  const code = [
    'useEffect(() => { useEffect(() => { bus.subscribe(run); }, []); }, []);',
    'useEffect(() => bus.subscribe(run), []);',
    'useEffect(() => { const stop = bus.subscribe(run); return stop; }, []);',
    'useEffect(() => { window.addEventListener("resize", run); return () => window.removeEventListener("resize", run); }, []);',
    'useEffect(() => { window.addEventListener("resize", run); return () => window.removeEventListener("scroll", run); }, []);',
    'useLayoutEffect(() => window.addEventListener("resize", run), []);',
  ].join('\n');
  expect(facts(code).filter(([k]) => k === 'listener-leak')).toEqual([1, 5, 6].map((n) => ['listener-leak', n]));
});

it('distinguishes React state from timer APIs and arbitrary functions, even with concise callbacks', () => {
  const code = [
    'function useExample() { const [item, change] = React.useState(0);',
    'useEffect(() => { setTimeout(work, 100); setLocale("es"); });',
    'useEffect(() => change(item + 1));',
    'useEffect(() => { if (item) return; change(2); });',
    'useEffect(() => { const work = () => change(1); });',
    'useEffect(() => { change(2); }, []); }',
  ].join('\n');
  expect(facts(code).filter(([k]) => k === 'endless-effect')).toEqual([['endless-effect', 3]]);
});

it('distinguishes render from event handlers and ignores unrelated timers in other components', () => {
  const code = [
    'function Other() { setInterval(run, 100); }',
    'const View = () => <Ctx.Provider value={{a}}><button onClick={() => rows.filter(ok).map(save)} /></Ctx.Provider>;',
    'const List = () => <div>{rows.filter(ok).map(render)}</div>;',
    'const Timed = () => { useEffect(() => { setInterval(run, 100); }, []); return <Ctx.Provider value={{a}} />; };',
  ].join('\n');
  expect(facts(code).filter(([k]) => /context|heavy-render/.test(String(k)))).toEqual([
    ['inline-context-value', 2],
    ['heavy-render-compute', 3],
    ['high-freq-context', 4],
  ]);
});

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'precision-'));
  try {
    const config = {
      strict: true,
      layers: [{ name: 'src', patterns: ['src/*'], allowedDependencies: [] }],
      dataAccessModules: [],
      noDirectDataAccessIn: [],
    };
    for (const [file, text] of Object.entries({ ...files, 'autopsia.config.json': JSON.stringify(config) })) {
      const target = join(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    const outcome = scanProject(root);
    if (!outcome.ok) throw Error(outcome.error.message);
    return outcome.result;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it('applies mobile list and animation checks only to native packages in a mixed workspace', () => {
  const code =
    'const Screen = () => <ScrollView>{items.map(x => <Item key={x.id}/>)}</ScrollView>;\n' +
    'const Other = () => <FlatList data={rows} renderItem={render}/>;\nAnimated.timing(value, {});';
  const files = Object.fromEntries(
    ['react-dom', 'expo', 'react-native', 'express'].flatMap((dep) => [
      ['src/' + dep + '/package.json', JSON.stringify({ dependencies: { [dep]: '*' } })],
      ['src/' + dep + '/Screen.tsx', code],
    ]),
  );
  const result = fixture(files);
  expect(result.graph).toHaveLength(4);
  for (const node of result.graph) {
    const kinds = node.codeFacts?.map((f) => f.kind) ?? [];
    expect(kinds).toEqual(
      /expo|react-native/.test(node.path) ? ['scrollview-map', 'flatlist-key', 'animated-js-driver'] : [],
    );
  }
  expect(affectedByLayer(result)).toEqual({ src: 2 });
});

it('inherits aliases, follows re-exports, and keeps broken aliases pending at full classification', () => {
  const result = fixture({
    'base.json': JSON.stringify({ compilerOptions: { paths: { '@lib/*': ['./src/*'] } } }),
    'tsconfig.json': '{"extends":"./base.json"}',
    'src/a.ts': "import { run } from '@lib/index'; export interface A {} export const go = run;",
    'src/index.ts': "export { run } from '@lib/b';",
    'src/b.ts': "import type { A } from '@lib/a'; export const run = (x:A) => x;",
    'src/c.ts': "import '@lib/missing';",
  });
  expect(result.analysis).toMatchObject({
    classifiedFiles: 4,
    complete: false,
    resolvedInternalDependencies: 3,
    unresolvedInternalDependencies: 1,
  });
  expect(result.violations.filter((v) => v.rule === 'circular-deps')).toEqual([]);
  expect(githubSummary(result)).toContain('Some parts of the code could not be read.');
  expect(githubSummary(result)).not.toContain('✅ 0');
  expect(result.readiness?.cleanArchVerdict).not.toBe('verified');
  expect(result.graph.find((n) => n.path.endsWith('b.ts'))?.typeOnlyImports).toEqual([join('src', 'a.ts')]);
});

it('keeps v1 timer debt stable across presentation languages and Windows paths', () => {
  const before = fixture({ 'src/useTick.ts': 'export function useTick(){useEffect(()=>{setInterval(run,100)},[])}' });
  const v = before.violations.find((item) => item.rule === 'memory-leak')!;
  const old = createBaseline([{ ...v, file: 'src\\useTick.ts' }], '');
  expect(old.violations[0].message).toBe('Fuga de timer (setInterval) sin limpieza al desmontar');
  const localized = present(v, 'en');
  expect(applyBaseline([localized], old).fresh).toEqual([]);
  expect(
    compareReports(before, { ...before, violations: before.violations.map((item) => present(item, 'en')) }).added,
  ).toEqual([]);
  expect(present(v, 'es').message).toBe('setInterval sigue funcionando al terminar: nadie lo cancela');
  expect(localized.message).toBe('setInterval keeps running when it should be over: nothing cancels it');
});
it('matches animation handles and avoids guessing when options are spread', () => {
  const code = [
    'useEffect(() => { const a = Animated.loop(fade); a.start(); return () => a.stop(); }, []);',
    'useEffect(() => { const a = Animated.loop(fade); a.start(); return () => other.stop(); }, []);',
    'useEffect(() => { const unused = Animated.loop(fade); }, []);',
    'Animated.timing(v, {...opts});',
    'Animated.spring(v, {toValue: 1});',
  ].join('\n');
  expect(facts(code).filter(([k]) => String(k).startsWith('anim'))).toEqual([
    ['animation-leak', 2],
    ['animated-js-driver', 5],
  ]);
});

it('keeps unresolved Windows internal paths out of the external package list', () => {
  const result = fixture({ 'src/entry.ts': String.raw`import 'C:\\work\\missing';` });
  expect(result.analysis?.unresolvedInternalDependencies).toBe(1);
  expect(result.graph[0].externalImports).toEqual([]);
});

it('only flags a ScrollView mapping its own children, not deferred render callbacks', () => {
  const code = [
    'const A = () => <ScrollView>{() => rows.map(row => <Item key={row.id}/>)}</ScrollView>;',
    'const B = () => <ScrollView>{rows.map(row => <Item key={row.id}/>)}</ScrollView>;',
  ].join('\n');
  expect(facts(code).filter(([kind]) => kind === 'scrollview-map')).toEqual([['scrollview-map', 2]]);
});

it('only follows a cleanup helper when invoked, including non-null assertions', () => {
  const code = [
    'useEffect(() => { const id = setInterval(run, 10); const stop = () => clearInterval(id!); return () => stop(); }, []);',
    'useEffect(() => { const id = setInterval(run, 10); const stop = () => clearInterval(id!); return () => other(); }, []);',
  ].join('\n');
  expect(facts(code).filter(([kind]) => kind === 'timer-leak')).toEqual([['timer-leak', 2]]);
});

it('un listener en algo que ya existía sigue siendo una fuga aunque se quite otra cosa', () => {
  const code = [
    "useEffect(() => { video.addEventListener('playing', draw); return () => video.remove(); }, []);",
    "useEffect(() => { const box = document.createElement('div'); window.addEventListener('resize', draw); return () => box.remove(); }, []);",
  ].join('\n');
  expect(facts(code).filter(([kind]) => kind === 'listener-leak')).toEqual([['listener-leak', 1], ['listener-leak', 2]]);
});

it('ordenar una copia propia no cambia los datos de nadie, tampoco si ya venía ordenada', () => {
  const code = [
    'export const a = (rows: readonly number[]) => { const list = [...rows].sort(); return list.reverse(); };',
    'export const b = (rows: number[]) => { const list = rows.sort(); return list; };',
    'export const c = (rows: number[]) => { const list = rows.sort(); return list.reverse(); };',
  ].join('\n');
  expect(facts(code).filter(([kind]) => kind === 'state-mutation')).toEqual([['state-mutation', 2], ['state-mutation', 3], ['state-mutation', 3]]);
});

describe('patrones vistos en apps React Native públicas', () => {
  const effect = (body: string) => `import { useEffect } from 'react';\ndeclare const EventEmitter: any, EV: string, show: any, draw: any, video: any, AppState: any, poll: any, navigation: any;\nexport function useX() {\n  useEffect(() => {\n${body}\n  }, []);\n}`;

  it.each([
    ['el emisor devuelve el listener que luego se quita', 'const l = EventEmitter.addEventListener(EV, show);\nreturn () => { EventEmitter.removeListener(EV, l); };'],
    ['un elemento creado aquí que se quita entero', "const canvas = document.createElement('canvas');\ncanvas.addEventListener('wheel', show);\nreturn () => canvas.remove();"],
    ['varios temporizadores en una lista', 'const timers = [setTimeout(draw, 50), setTimeout(draw, 900)];\nreturn () => { timers.forEach(clearTimeout); };'],
    ['temporizadores que se van añadiendo', 'const timers: any[] = [];\ntimers.push(setTimeout(draw, 50));\nreturn () => timers.forEach((t) => clearTimeout(t));'],
    ['listener con señal de aborto', "const c = new AbortController();\nvideo.addEventListener('playing', draw, { signal: c.signal });\nreturn () => c.abort();"],
['limpiezas asignadas más tarde', "let a: any, b: any;\nconst s = AppState.addEventListener('change', show);\na = () => s.remove();\nif (poll) { const i = setInterval(show, poll); b = () => clearInterval(i); }\nreturn () => { a?.(); b?.(); };"],
    ['addListener de React Navigation devuelto', "const unsubscribe = navigation.addListener('focus', show);\nreturn unsubscribe;"],
    ['temporizador condicional', 'const id = poll ? setInterval(show, poll) : undefined;\nreturn () => clearInterval(id);'],
    ['suscripción condicional', 'const s = poll && EventEmitter.addListener(EV, show);\nreturn () => s?.remove();'],
    ['evento con conversión de tipo', "EventEmitter.addListener('x' as any, show);\nreturn () => EventEmitter.removeListener('x' as any, show);"],
    ['setTimeout de un solo uso al pulsar', 'EventEmitter.onPress = () => { setTimeout(show, 100); };'],
  ])('no confunde con una fuga: %s', (_, body) => {
    expect(facts(effect(body)).filter(([kind]) => /leak$/.test(String(kind)))).toEqual([]);
  });

  it.each([
    ['otro evento', 'const l = EventEmitter.addEventListener(EV, show);\nreturn () => { EventEmitter.removeListener("otro", l); };'],
    ['otra lista', 'const timers = [setTimeout(draw, 50)]; const others: any[] = [];\nreturn () => { others.forEach(clearTimeout); };'],
    ['nadie: devuelve el objeto de Keyboard, no una función', "const s = EventEmitter.addListener('show', show);\nreturn s;"],
    ['nadie: setInterval al pulsar', 'EventEmitter.onPress = () => { setInterval(show, 100); };'],
    ['señal que nadie aborta', "const c = new AbortController();\nvideo.addEventListener('playing', draw, { signal: c.signal });\nreturn () => {};"],
  ])('sigue avisando si la limpieza es de %s', (_, body) => {
    expect(facts(effect(body)).filter(([kind]) => /leak$/.test(String(kind)))).toHaveLength(1);
  });

  it('un setInterval global vive lo mismo que la app', () => {
    expect(facts('setInterval(check, 2000);')).toEqual([]);
    expect(facts('function start() { setInterval(check, 2000); }').map(([kind]) => kind)).toEqual(['open-interval']);
    expect(facts("import { useRef } from 'react'; function start() { setInterval(check, 2000); }").map(([kind]) => kind)).toEqual(['timer-leak']);
  });

  it('solo hay carrera si el efecto puede repetirse', () => {
    const code = (deps: string) => `useEffect(() => { const load = async () => { const u = await get(id); setUser(u); }; load(); }, ${deps});`;
    const races = (deps: string) => facts(code(deps)).filter(([kind]) => kind === 'async-effect-race');
    expect(races('[]')).toEqual([]);
    expect(races('[id]')).toHaveLength(1);
  });

  it('!!lista.length es un booleano y no pinta un 0', () => {
    const jsx = (left: string) => `export const A = ({ items }: any) => <b>{${left} && <i />}</b>;`;
    expect(facts(jsx('!!items.length')).filter(([kind]) => kind === 'leaked-render')).toEqual([]);
    expect(facts(jsx('items.length')).filter(([kind]) => kind === 'leaked-render')).toHaveLength(1);
  });
});
