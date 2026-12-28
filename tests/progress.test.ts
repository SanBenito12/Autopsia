import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkProgress, initPlan, ProgressReport, verifyProject } from '../src/api';
import { runCli } from './setup/cli';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-progress-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, unknown>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
}

function progress(): ProgressReport {
  const outcome = checkProgress(root);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.report;
}

const statuses = ({ goals }: ProgressReport) => goals.map(({ name, checks }) => [name, ...checks.map(({ kind, status }) => `${kind}:${status}`)]);

const LOGIN = 'src/presentation/screens/LoginScreen.tsx';
const app = {
  'package.json': { dependencies: { react: '*', 'react-native': '*', '@react-navigation/native-stack': '*' } },
  'src/presentation/navigation/Root.tsx': [
    "import { createNativeStackNavigator } from '@react-navigation/native-stack';", "import { LoginScreen } from '../screens/LoginScreen';",
    'const Stack = createNativeStackNavigator();', 'export const Root = () => <Stack.Navigator><Stack.Screen name="Login" component={LoginScreen} /></Stack.Navigator>;',
  ].join('\n'),
  [LOGIN]: "import { Text } from 'react-native';\nexport const LoginScreen = () => <Text>Hola</Text>;\n",
};
const plan = { goals: [{ name: 'Entrar', screens: ['Login'] }, { name: 'Pagar', screens: ['Pay'], tests: false }] };
const test = "import { LoginScreen } from './LoginScreen';\nit('saluda', () => { expect(LoginScreen().props.children).toBe('Hola'); });\n";

describe('autopsia progress', () => {
  it('sin plan no inventa un porcentaje', () => {
    write(app);
    expect(checkProgress(root)).toEqual({ ok: false, reason: 'no-plan' });
  });

  it('una pieza cuenta cuando existe, está limpia y tiene un test que la usa', () => {
    write({ ...app, 'autopsia.plan.json': plan });
    expect(statuses(progress())).toEqual([['Entrar', 'screen:done', 'test:missing'], ['Pagar', 'screen:missing']]);
    expect(progress().percent).toBe(33);
    write({ 'src/presentation/screens/LoginScreen.test.tsx': test });
    expect(progress()).toMatchObject({ done: 2, total: 3, percent: 66 });
  });

  it('un botón vacío o un test que no comprueba nada quitan la pieza', () => {
    write({
      ...app, 'autopsia.plan.json': plan,
      [LOGIN]: "import { Pressable, Text } from 'react-native';\nexport const LoginScreen = () => <Pressable onPress={() => {}}><Text>Entrar</Text></Pressable>;\n",
      'src/presentation/screens/LoginScreen.test.tsx': "import { LoginScreen } from './LoginScreen';\nit('existe', () => { LoginScreen(); });\n",
    });
    expect(statuses(progress())[0]).toEqual(['Entrar', 'screen:broken', 'test:broken']);
  });

  it('aceptar la deuda no la convierte en trabajo terminado', () => {
    write({ ...app, 'autopsia.plan.json': plan, [LOGIN]: "import { View } from 'react-native';\nexport const LoginScreen = () => <View>Hola</View>;\n" });
    write({ 'autopsia-baseline.json': { version: 1, updatedAt: '', violations: [{ rule: 'broken-flow', file: LOGIN, message: 'Texto fuera de <Text>: «Hola» está dentro de <View>' }] } });
    expect(statuses(progress())[0][1]).toBe('screen:broken');
  });

  it('una tarea de SpecKit marcada solo cuenta si su archivo existe y está limpio', () => {
    write({ ...app, 'specs/001-login/tasks.md': [
      '# Tareas', '## Fase 1: Entrar', `- [x] T001 Pantalla en \`${LOGIN}\``, '- [x] T002 Servicio en src/services/auth.ts', '- [ ] T003 Recuperar contraseña', '- [x] T004 Decidir los textos',
    ].join('\n') });
    const [goal] = progress().goals;
    expect([goal.name, ...goal.checks.map(({ status }) => status)]).toEqual(['Fase 1: Entrar', 'done', 'broken', 'missing', 'done']);
    expect(goal.checks[1].reason).toEqual({ code: 'progress.markedMissing', params: { p0: 'src/services/auth.ts' } });
  });

  it('entiende las rutas entre paréntesis y no pide lo que se genera ni lo que es de otro proyecto', () => {
    const nested = path.join(root, 'app');
    write({
      'app/package.json': app['package.json'], 'app/src/lib/errors.ts': 'export const a = 1;\n', 'app/src/app/(tabs)/home.ts': 'export const b = 1;\n', 'web/src/a.ts': '',
      'app/specs/001/tasks.md': [
        '- [x] Errores (src/lib/errors.ts, src/app/(tabs)/home.ts)', '- [x] Compilar (dist/app.d.ts)', '- [x] Igual que en web/src/mocks/sessions.ts', '- [x] Falta (src/lib/none.ts)',
      ].join('\n'),
    });
    const outcome = checkProgress(nested);
    expect(outcome.ok && outcome.report.goals[0].checks.map(({ status, reason }) => reason?.params.p0 ?? status)).toEqual(['done', 'done', 'done', 'src/lib/none.ts']);
  });

  it('las rutas de un backend en otra carpeta también se revisan', () => {
    write({
      'app/package.json': app['package.json'], 'app/src/infrastructure/a.ts': 'export const a = 1;\n',
      'app/autopsia.config.json': { layers: [{ name: 'infrastructure', patterns: ['src/infrastructure/*'] }], dataAccessModules: [], noDirectDataAccessIn: [], backend: '../api' },
      'app/autopsia.plan.json': { goals: [{ name: 'API', routes: ['GET /good', 'GET /bad', 'GET /none'], files: ['../api/src/routes/good.ts'], tests: false }] },
      'api/package.json': { dependencies: { hono: '*' } },
      'api/src/routes/good.ts': "import { Hono } from 'hono';\nexport const good = new Hono();\ngood.get('/good', (c) => c.text('a'));\n",
      'api/src/routes/bad.ts': "import { Hono } from 'hono';\nexport const bad = new Hono();\nconst load = async () => 1;\nbad.get('/bad', (c) => c.json(load()));\n",
    });
    const outcome = checkProgress(path.join(root, 'app'));
    expect(outcome.ok && statuses(outcome.report)).toEqual([['API', 'route:done', 'route:broken', 'route:missing', 'file:done']]);
  });

  it('el borrador incluye lo que el código pide y todavía no existe, y nunca pisa un plan', () => {
    write({ ...app, [LOGIN]: "export const LoginScreen = ({ navigation }) => { navigation.navigate('Profile'); return null; };\n" });
    const created = initPlan(root);
    expect(created.status === 'created' && created.plan?.goals.flatMap(({ screens }) => screens)).toEqual(['Login', 'Profile']);
    expect(initPlan(root).status).toBe('exists');
  });

  it('un plan mal escrito explica qué se esperaba', () => {
    write({ ...app, 'autopsia.plan.json': { goals: [{ screens: 'Login' }] } });
    expect(() => checkProgress(root)).toThrow('autopsia.plan.json');
  });
});

describe('autopsia ready', () => {
  const ok = 'node -e ""';
  const api = {
    'package.json': { scripts: { test: ok, lint: ok, build: ok }, dependencies: { hono: '*' } },
    'src/routes/health.ts': "import { Hono } from 'hono';\nexport const health = new Hono();\nhealth.get('/health', (c) => c.text('ok'));\n",
    'src/routes/health.test.ts': "import { health } from './health';\nit('responde', async () => { expect((await health.request('/health')).status).toBe(200); });\n",
    'autopsia.plan.json': { goals: [{ name: 'Salud', routes: ['GET /health'] }] },
  };
  const ready = async () => {
    const { verdict, steps } = await verifyProject(root, { release: true });
    return { verdict, ...Object.fromEntries(steps.map(({ id, status }) => [id, status])) };
  };

  it('todo listo solo cuando cada comprobación pasa', async () => {
    write(api);
    expect(await ready()).toEqual({ verdict: 'passed', scan: 'passed', types: 'not-applicable', lint: 'passed', tests: 'passed', finish: 'passed', plan: 'passed', build: 'passed', flows: 'not-applicable' });
  });

  it('el plan y las pruebas de pantalla son opcionales, pero dice qué dejó sin comprobar', async () => {
    write({ ...api, 'package.json': { ...api['package.json'], dependencies: { hono: '*', 'react-dom': '*' } } });
    fs.rmSync(path.join(root, 'autopsia.plan.json'));
    expect(await ready()).toMatchObject({ verdict: 'passed', build: 'passed', flows: 'not-applicable', plan: 'not-applicable' });
    const { limits, judgement } = await verifyProject(root, { release: true });
    expect(limits.map(({ code }) => code)).toEqual(['limit.logic', 'limit.flows']);
    expect(judgement?.state).toBe('ready');
  });

  it('las tareas pendientes de SpecKit no frenan: pueden ser de una versión futura', async () => {
    write({ ...api, 'specs/002-futuro/tasks.md': '- [ ] Pagos con tarjeta en src/pay.ts\n' });
    fs.rmSync(path.join(root, 'autopsia.plan.json'));
    expect(await ready()).toMatchObject({ verdict: 'passed', plan: 'not-applicable', build: 'passed' });
  });

  it('sin pruebas nunca dice que está listo', async () => {
    write({ ...api, 'package.json': { ...api['package.json'], scripts: { lint: ok, build: ok } } });
    expect(await ready()).toMatchObject({ verdict: 'incomplete', tests: 'missing' });
    write({ ...api, 'autopsia.plan.json': {} });
    fs.rmSync(path.join(root, 'autopsia.plan.json'));
    write({ 'src/routes/health.test.ts': "it('está definido', () => { expect(1 + 1).toBeDefined(); });\n" });
    expect(await ready()).toMatchObject({ verdict: 'incomplete', tests: 'missing' });
  });

  it('con el plan a medias o un control sin terminar no llega a compilar', async () => {
    write({ ...api, 'autopsia.plan.json': { goals: [{ name: 'Salud', routes: ['GET /health', 'GET /version'] }] } });
    expect(await ready()).toMatchObject({ verdict: 'failed', plan: 'failed', build: 'missing' });
  });

  it('la comprobación rápida no compila, así que nunca basta para decir «Listo»', async () => {
    write(api);
    const { verdict, judgement } = await verifyProject(root);
    expect(verdict).toBe('passed');
    expect(judgement).toMatchObject({ state: 'unchecked', missing: ['build'] });
  });

  it('un posible fallo sin mirar impide decir «Listo», y aceptar ese basta', { timeout: 60_000 }, async () => {
    write({ ...api, 'src/services/invite.ts': "export const invite = () => ({ token: Math.random().toString(36) });\n", 'src/routes/invite.ts': "import { invite } from '../services/invite';\nconsole.info(invite());\n" });
    fs.rmSync(path.join(root, 'autopsia.plan.json'));
    const { judgement } = await verifyProject(root, { release: true });
    expect(judgement).toMatchObject({ state: 'review', counts: { blocks: 0, review: 1 } });
    const { status, stdout } = runCli(['ready', root, '--lang', 'es']);
    expect(status).toBe(1);
    expect(stdout).toContain('FALTA REVISAR');
    expect(stdout).toContain('Un posible fallo necesita que lo mires tú.');
    expect(stdout).toContain(`accept ${root} --only src/services/invite.ts:1`);
    expect(runCli(['accept', root, '--only', 'src/services/invite.ts:9', '--lang', 'es'])).toMatchObject({ status: 1 });
    expect(runCli(['accept', root, '--only', './src/services/invite.ts:1', '--lang', 'es']).stdout).toContain('✔ Aceptado');
    expect(runCli(['ready', root, '--lang', 'es'])).toMatchObject({ status: 0, stdout: expect.stringContaining('LISTO PARA PRODUCCIÓN') as string });
  });
});
