import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanProject } from '../src/api';
import { Violation } from '../src/domain/types';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-delivery-')); });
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

const codeOf = (violation: Violation): string => violation.diagnostic?.message.code.replace('rule.', '') ?? '';
/** `archivo:línea` de los hallazgos de un tipo. */
const found = (code: string): string[] => scan().filter((v) => codeOf(v) === code).map((v) => `${v.file.replace(/\\/g, '/')}:${v.line}`);

const packageJson = (dependencies: string[]) => JSON.stringify({ dependencies: Object.fromEntries(dependencies.map((name) => [name, '*'])) });
const NATIVE = ['react', 'react-native', '@react-navigation/native', '@react-navigation/native-stack'];
const SCREEN = 'src/presentation/screens/Home.tsx';
const screen = (body: string, imports = "import { Pressable, Text, View } from 'react-native';") => `${imports}\nexport const Home = () => (\n${body}\n);\n`;

describe('pantallas de React Native', () => {
  beforeEach(() => { write({ 'package.json': packageJson(NATIVE) }); });

  it('avisa del texto fuera de <Text>, también detrás de && o en una variable', () => {
    write({ [SCREEN]: screen('<View>\n  Hola\n  {ok && "Listo"}\n  <>{name}</>\n  <Text>Bien</Text>\n</View>', "import { Text, View } from 'react-native';\ndeclare const ok: boolean; declare const name: string;") });
    expect(found('rawText')).toEqual([`${SCREEN}:5`, `${SCREEN}:6`, `${SCREEN}:7`]);
    expect(scan().find((v) => codeOf(v) === 'rawText')?.severity).toBe('error');
  });

  it.each([
    ['un componente propio que se llama View', "import { View } from './View';", '<View>Hola</View>'],
    ['espacios, comentarios y otros componentes', "import { Text, View } from 'react-native';", '<View>\n  {/* nota */}\n  {ok && <Text>Hola</Text>}\n  {" "}\n</View>'],
    ['la versión web', "import { Text } from 'react-native';", '<Text>Hola</Text>'],
  ])('no confunde %s', (_, imports, body) => {
    write({ [SCREEN]: screen(body, imports) });
    expect(found('rawText')).toEqual([]);
  });

  const navigator = (screens: string) => [
    "import { createNativeStackNavigator } from '@react-navigation/native-stack';", "import { Home } from '../screens/Home';",
    'const Stack = createNativeStackNavigator();', `export const Root = () => <Stack.Navigator>${screens}</Stack.Navigator>;`,
  ].join('\n');
  const visits = (target: string) => `export const Home = ({ navigation }) => {\n  navigation.navigate(${target});\n  return null;\n};\n`;

  it('encuentra las pantallas a las que se navega y nadie registra, y sugiere la parecida', () => {
    write({ 'src/presentation/navigation/Root.tsx': navigator('<Stack.Screen name="OrderDetails" component={Home} />'), [SCREEN]: visits("'OrderDetail'") });
    const violation = scan().find((v) => codeOf(v) === 'unknownScreen');
    expect([violation?.line, violation?.severity, violation?.diagnostic?.detail]).toEqual([2, 'error', { code: 'rule.unknownScreenSimilar', params: { p0: 'OrderDetails' } }]);
    write({ [SCREEN]: visits("'OrderDetails'") });
    expect(found('unknownScreen')).toEqual([]);
  });

  it('entiende la API estática y la pantalla interior', () => {
    const file = 'src/presentation/navigation/Root.tsx';
    write({
      [file]: "import { createNativeStackNavigator } from '@react-navigation/native-stack';\nimport { Home } from '../screens/Home';\nexport const Root = createNativeStackNavigator({ screens: { Tabs: Home }, groups: { Modal: { screens: { Pay: { screen: Home } } } } });\n",
      [SCREEN]: visits("'Tabs', { screen: 'Gone' }"),
    });
    expect(scan().filter((v) => codeOf(v) === 'unknownScreen').map((v) => v.diagnostic?.message.params.p0)).toEqual(['Gone']);
    write({ [SCREEN]: visits("'Pay'") });
    expect(found('unknownScreen')).toEqual([]);
  });

  it('calla si algún nombre solo se conoce al ejecutar', () => {
    write({ 'src/presentation/navigation/Root.tsx': navigator('<Stack.Screen name="Home" component={Home} />{names.map((name) => <Stack.Screen key={name} name={name} component={Home} />)}'), [SCREEN]: visits("'Gone'") });
    expect(found('unknownScreen')).toEqual([]);
  });

  it('señala los botones que no hacen nada', () => {
    write({ [SCREEN]: screen('<View>\n<Pressable onPress={() => {}}><Text>Pagar</Text></Pressable>\n<Pressable onPress={() => console.log("x")}><Text>Enviar</Text></Pressable>\n<Pressable><Text>Borrar</Text></Pressable>\n</View>') });
    expect([found('emptyHandler'), found('placeholderHandler'), found('inertControl')]).toEqual([[`${SCREEN}:4`], [`${SCREEN}:5`], [`${SCREEN}:6`]]);
    expect(scan().find((v) => v.rule === 'unfinished')?.severity).toBe('warning');
  });

  it('un botón que avisa «próximamente» no impide publicar; uno que solo escribe en la consola, sí', () => {
    write({ [SCREEN]: screen('<View>\n<Pressable onPress={() => toast("Calendario: próximamente")}><Text>Ver calendario</Text></Pressable>\n<Pressable onPress={() => console.log("pendiente")}><Text>Enviar</Text></Pressable>\n</View>') });
    expect(scan().filter((v) => v.rule === 'unfinished').map((v) => [codeOf(v), v.confidence])).toEqual([['comingSoon', 'probable'], ['placeholderHandler', 'confirmed']]);
  });

  it.each([
    ['uno desactivado', '<Pressable disabled onPress={() => {}}><Text>Pagar</Text></Pressable>'],
    ['una función vacía con su motivo', '<Pressable onPress={() => { /* el gesto lo atiende el padre */ }}><Text>Pagar</Text></Pressable>'],
    ['el fondo de un modal, que solo frena el toque', '<Pressable onPress={() => {}}><View><Text>A</Text><Text>B</Text><Text>C</Text><Text>D</Text></View></Pressable>'],
    ['uno que recibe las props de fuera', '<Pressable {...props}><Text>Pagar</Text></Pressable>'],
  ])('no confunde %s', (_, body) => {
    write({ [SCREEN]: screen(body) });
    expect(scan().filter((v) => v.rule === 'unfinished')).toEqual([]);
  });
});

describe('lo que solo falla en el teléfono', () => {
  const API = 'src/infrastructure/api.ts';

  it('process.env no existe en React Native sin un plugin; en Expo solo EXPO_PUBLIC_', () => {
    write({ 'package.json': packageJson(NATIVE), [API]: 'export const a = process.env.API_URL;\nexport const b = process.env.NODE_ENV;\n' });
    expect(found('missingEnv')).toEqual([`${API}:1`]);
    write({ 'package.json': packageJson([...NATIVE, 'react-native-dotenv']) });
    expect(found('missingEnv')).toEqual([]);
    write({ 'package.json': packageJson([...NATIVE, 'expo']), [API]: 'export const a = process.env.EXPO_PUBLIC_API;\nexport const b = process.env.SECRET;\n' });
    expect(found('missingExpoEnv')).toEqual([`${API}:2`]);
  });

  it('una dirección local avisa, salvo que el código distinga desarrollo', () => {
    write({ 'package.json': packageJson(NATIVE), [API]: "export const url = 'http://localhost:3000';\n" });
    expect(found('devUrl')).toEqual([`${API}:1`]);
    write({ [API]: "export const url = __DEV__ ? 'http://localhost:3000' : 'https://api.example.com';\nexport const isLocal = (u: string) => u.startsWith('http://localhost');\n" });
    expect(found('devUrl')).toEqual([]);
  });

  it('un paquete que nadie instaló', () => {
    const file = 'src/domain/money.ts';
    write({ 'package.json': packageJson(NATIVE), [file]: "import { format } from 'react-native-made-up/lib';\nimport type { X } from 'only-types';\nimport 'node:fs';\nexport const f: X = format;\n" });
    expect(found('undeclaredPackage')).toEqual([`${file}:1`]);
  });

  it.each([
    ['está instalado', 'node_modules/made-up/package.json', '{}'],
    ['llega con otro paquete', 'yarn.lock', 'made-up@^1.0.0:\n  version "1.0.0"\n'],
    ['es un alias de Babel', 'babel.config.js', "module.exports = { alias: { 'made-up': './src' } };\n"],
    ['es un alias de TypeScript en otro tsconfig', 'tsconfig.app.json', '{ "compilerOptions": { "paths": { "made-up": ["./src/x"] } } }'],
    ['se declara a mano', 'src/types.d.ts', "declare module 'made-up';\n"],
  ])('un paquete no falta si %s', (_, file, text) => {
    write({ 'package.json': packageJson(NATIVE), 'src/domain/a.ts': "import { x } from 'made-up';\nexport const y = x;\n", [file]: text });
    expect(found('undeclaredPackage')).toEqual([]);
  });

  const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
  const PLIST = 'ios/App/Info.plist';
  const camera = { 'package.json': packageJson([...NATIVE, 'react-native-vision-camera']), [API]: "import { Camera } from 'react-native-vision-camera';\nexport const c = Camera;\n" };

  it('una librería nativa sin su permiso, y deja de avisar al declararlo', () => {
    write({ ...camera, [MANIFEST]: '<manifest></manifest>', [PLIST]: '<plist></plist>' });
    expect([found('missingPermission'), found('missingUsageText')]).toEqual([[`${API}:1`], [`${API}:1`]]);
    write({ [MANIFEST]: '<uses-permission android:name="android.permission.CAMERA"/>', [PLIST]: '<plist><key>NSCameraUsageDescription</key></plist>' });
    expect([found('missingPermission'), found('missingUsageText')]).toEqual([[], []]);
  });

  it('no opina de los permisos sin carpetas nativas ni si la librería ya los trae', () => {
    write(camera);
    expect(found('missingPermission')).toEqual([]);
    write({ [MANIFEST]: '<manifest></manifest>', 'node_modules/react-native-vision-camera/android/src/main/AndroidManifest.xml': '<uses-permission android:name="android.permission.CAMERA"/>' });
    expect(found('missingPermission')).toEqual([]);
  });

  const GRADLE = 'android/app/build.gradle';
  it('la versión release firmada con la clave de desarrollo', () => {
    write({ 'package.json': packageJson(NATIVE), [API]: 'export const a = 1;\n', [GRADLE]: 'android {\n  buildTypes {\n    debug { signingConfig signingConfigs.debug }\n    release {\n      signingConfig signingConfigs.debug\n    }\n  }\n}\n' });
    expect(found('debugSigning')).toEqual([`${GRADLE}:5`]);
    write({ [GRADLE]: 'android {\n  buildTypes {\n    release {\n      // signingConfig signingConfigs.debug\n      signingConfig signingConfigs.release\n    }\n  }\n}\n' });
    expect(found('debugSigning')).toEqual([]);
  });
});

describe('APIs de Hono y Express', () => {
  const FILE = 'src/routes/users.ts';
  const api = (...lines: string[]) => ({ 'package.json': packageJson(['hono']), [FILE]: ["import { Hono } from 'hono';", 'export const users = new Hono();', ...lines].join('\n') });

  it('una ruta que otra tapa, salvo que esa sea selectiva o deje pasar', () => {
    write(api("users.get('/:id', (c) => c.text('a'));", "users.get('/me', (c) => c.text('b'));", "users.post('/me', (c) => c.text('c'));"));
    expect(found('shadowedRoute')).toEqual([`${FILE}:4`]);
    write(api("users.get('/:id{[0-9]+}', (c) => c.text('a'));", "users.get('/me', (c) => c.text('b'));"));
    expect(found('shadowedRoute')).toEqual([]);
    write(api("users.get('/:id', (c) => c.text('a'));", "users.get('/me/orders', (c) => c.text('b'));", "users.get('/:name', (c) => c.text('c'));"));
    expect(found('shadowedRoute')).toEqual([]);
    write(api("users.get('/:id', async (c, next) => { await next(); });", "users.get('/me', (c) => c.text('b'));"));
    expect(found('shadowedRoute')).toEqual([]);
  });

  it('una promesa sin esperar en la respuesta', () => {
    write(api('const load = async () => ({ id: 1 });', "users.get('/a', (c) => c.json(load()));", "users.get('/b', (c) => c.json({ user: load() }));", "users.get('/c', async (c) => c.json(await load()));"));
    expect(found('promiseResponse')).toEqual([`${FILE}:4`, `${FILE}:5`]);
  });

  it('una contraseña en la respuesta, pero no el error de un formulario', () => {
    write(api('declare const user: { id: string; password: string };', 'declare const errors: { password: string };',
      "users.get('/a', (c) => c.json(user));", "users.get('/b', (c) => c.json({ user }));", "users.get('/c', (c) => c.json({ errors }));", "users.get('/d', (c) => c.json({ id: user.id }));"));
    expect(found('leakedPassword')).toEqual([`${FILE}:5`, `${FILE}:6`]);
  });

  it('las rutas que cambian datos sin sesión: una vez si nadie la pide, en cada una si las demás sí', () => {
    write(api("users.delete('/:id', (c) => c.text('a'));", "users.post('/', (c) => c.text('b'));", "users.post('/login', (c) => c.text('c'));"));
    expect([found('openApi'), found('openRoute')]).toEqual([[`${FILE}:3`], []]);
    write(api("users.post('/login', (c) => c.text('a'));"));
    expect([found('openApi'), found('openRoute')]).toEqual([[], []]);
    write(api("users.delete('/:id', requireAuth, (c) => c.text('a'));", "users.post('/', (c) => c.text('b'));", "users.put('/', (c) => c.text(c.get('user').id));"));
    // Leer el usuario no comprueba nada: sin requireAuth, nadie lo dejó ahí
    expect([found('openApi'), found('openRoute')]).toEqual([[], [`${FILE}:4`, `${FILE}:5`]]);
  });
});

describe('la app y su backend', () => {
  const CLIENT = 'src/infrastructure/client.ts';
  const backend = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-backend-'));
  beforeEach(() => {
    fs.mkdirSync(path.join(backend, 'src'), { recursive: true });
    fs.writeFileSync(path.join(backend, 'package.json'), packageJson(['hono']));
    fs.writeFileSync(path.join(backend, 'src/index.ts'), [
      "import { Hono } from 'hono';", "const app = new Hono().basePath('/api');", "app.get('/orders', (c) => c.json([]));", "app.get('/orders/:id', (c) => c.json({}));", 'export default app;',
    ].join('\n'));
    write({
      'package.json': packageJson(NATIVE),
      'autopsia.config.json': JSON.stringify({ layers: [{ name: 'infrastructure', patterns: ['src/infrastructure/*'] }], dataAccessModules: [], noDirectDataAccessIn: [], backend }),
    });
  });

  const calls = (...lines: string[]) => write({ [CLIENT]: ['declare const BASE: string; declare const id: string;', ...lines].join('\n') });

  it('encuentra la ruta mal escrita y el método equivocado', () => {
    calls('export const a = () => fetch(`${BASE}/api/order`);', "export const b = () => fetch(`${BASE}/api/orders`, { method: 'DELETE' });");
    const violations = scan().filter((v) => v.rule === 'api-calls');
    expect(violations.map((v) => [v.line, codeOf(v), v.severity])).toEqual([[2, 'unknownEndpoint', 'error'], [3, 'wrongMethod', 'error']]);
    expect(violations[0].diagnostic?.detail).toEqual({ code: 'rule.unknownEndpointSimilar', params: { p0: '/api/orders' } });
  });

  it('una dirección que solo se parece por la forma no es la misma ruta con otro método', () => {
    fs.appendFileSync(path.join(backend, 'src/index.ts'), "\napp.post('/orders/:id/pay', (c) => c.json({}));\n");
    calls('export const a = () => fetch(`/api/orders/${id}/charge`, { method: "POST" });', 'export const b = () => fetch(`/api/orders/${id}/pay`, { method: "POST" });', 'export const c = () => fetch(`/api/orders/${id}/pay`);');
    const violations = scan().filter((v) => v.rule === 'api-calls');
    expect(violations.map((v) => [v.line, codeOf(v), v.diagnostic?.detail?.params])).toEqual([[2, 'unknownEndpoint', { p0: '/api/orders/:id/pay' }], [4, 'wrongMethod', {}]]);
  });

  it('acepta prefijos en la URL base, parámetros, query, axios y otros servicios', () => {
    write({ 'package.json': packageJson([...NATIVE, 'axios']) });
    calls("import axios from 'axios';", 'export const a = () => fetch(`${BASE}/orders`);', 'export const b = () => fetch(`${BASE}/api/orders/${id}?full=1`);',
      'export const c = () => axios.get(`/api/orders/${id}`);', "export const d = () => fetch('https://maps.example.com/api/geocode');", 'export const e = () => fetch(`${BASE}/v1/charges`);');
    expect(scan().filter((v) => v.rule === 'api-calls')).toEqual([]);
  });

  it('sigue las funciones que envuelven a fetch, las constantes y los parámetros', () => {
    calls(
      'const ORDERS = `${BASE}/api/orders`;', 'const URLS = { one: (n: string) => `${ORDERS}/${n}`, bad: `${BASE}/api/ordrs` };',
      'async function send(url: string, init?: RequestInit) { return fetch(url, { ...init, headers: {} }); }',
      "const request = (path: string, method: string, body?: unknown) => send(`${BASE}/api${path}`, { method, body: JSON.stringify(body) });",
      "const call = ({ path, method = 'GET' }: { path: string; method?: string }) => request(path, method);",
      'export const good = () => [send(ORDERS), send(URLS.one(id)), request(`/orders/${id}`, "GET"), call({ path: "/orders" })];',
      'export const getOrders = () => send(ORDERS);', 'export const screen = () => getOrders();',
      'export const bad = () => send(URLS.bad);', "export const wrong = () => request('/orders', 'DELETE');", "export const lost = () => call({ path: '/orders/a/b' });",
    );
    expect(found('unknownEndpoint')).toEqual([`${CLIENT}:10`, `${CLIENT}:12`]);
    expect(found('wrongMethod')).toEqual([`${CLIENT}:11`]);
  });

  it('otro servicio con dominio propio no se compara; el dominio del backend, sí', () => {
    calls("const PAY = 'https://pay.example.com';", "const API = 'https://api.example.org';", 'export const a = () => fetch(`${PAY}/api/orders-x`);',
      'export const b = () => fetch(`${API}/api/orders/${id}`);', 'export const c = () => fetch(`${API}/api/order`);');
    expect(found('unknownEndpoint')).toEqual([`${CLIENT}:6`]);
  });

  it('una ruta con comodín responde por lo que cuelga de ella, y por nada más', () => {
    fs.appendFileSync(path.join(backend, 'src/index.ts'), "\napp.all('/auth/*', (c) => c.text('ok'));\n");
    calls("export const a = () => fetch(`${BASE}/api/auth/callback/google`, { method: 'POST' });", 'export const b = () => fetch(`${BASE}/api/billing/plan`);');
    expect(found('unknownEndpoint')).toEqual([`${CLIENT}:3`]);
  });

  it('una carpeta de backend que no existe se dice claramente', () => {
    write({ 'autopsia.config.json': JSON.stringify({ layers: [{ name: 'a', patterns: ['src/*'] }], dataAccessModules: [], noDirectDataAccessIn: [], backend: '../nada' }) });
    const outcome = scanProject(root);
    expect(outcome.ok ? '' : outcome.error.message).toContain('../nada');
  });
});

describe('respuestas, esperas y botones en web', () => {
  const FILE = 'src/components/Search.tsx';
  const component = (body: string) => ({
    'package.json': packageJson(['react', 'react-dom']),
    [FILE]: `import { useEffect, useState } from 'react';\nexport function Search({ q }: { q: string }) {\n  const [items, setItems] = useState([]);\n  const [loading, setLoading] = useState(false);\n${body}\n  return <p>{items}{loading}</p>;\n}\n`,
  });

  it('fetch sin comprobar si salió bien', () => {
    write(component('  const load = async () => { const res = await fetch("/x"); setItems(await res.json()); };\n  const other = () => fetch("/x").then((r) => r.json()).then(setItems).catch(alert);'));
    expect(found('uncheckedResponse')).toEqual([`${FILE}:5`, `${FILE}:6`]);
    write(component('  const load = async () => { const res = await fetch("/x"); if (!res.ok) return; setItems(await res.json()); };\n  const file = async () => { const res = await fetch("file:///a"); return res.blob(); };'));
    expect(found('uncheckedResponse')).toEqual([]);
  });

  it('una respuesta vieja que pisa a la nueva y una carga que no termina, también con .then()', () => {
    write(component('  useEffect(() => {\n    setLoading(true);\n    load(q).then((d) => { setItems(d); setLoading(false); });\n  }, [q]);'));
    expect([found('asyncEffectRace'), found('stuckLoading')]).toEqual([[`${FILE}:5`], [`${FILE}:6`]]);
    write(component('  useEffect(() => {\n    let active = true;\n    setLoading(true);\n    load(q).then((d) => { if (active) setItems(d); }).finally(() => setLoading(false));\n    return () => { active = false; };\n  }, [q]);'));
    expect([found('asyncEffectRace'), found('stuckLoading')]).toEqual([[], []]);
  });

  it('un catch vacío en una promesa, salvo que explique por qué', () => {
    write(component('  const a = () => { save().catch(() => {}); };\n  const b = () => { save().catch(() => { /* sin red no pasa nada */ }); };'));
    expect(found('silentCatch')).toEqual([`${FILE}:5`]);
  });

  it('un <button> sin acción, salvo dentro de un formulario', () => {
    const page = (body: string) => ({ 'package.json': packageJson(['react', 'react-dom']), [FILE]: `export const Save = () => ${body};\n` });
    write(page('<button>Guardar</button>'));
    expect(found('inertControl')).toEqual([`${FILE}:1`]);
    write(page('<form><button>Guardar</button></form>'));
    expect(found('inertControl')).toEqual([]);
    write(page('<Dialog.Trigger asChild><button>Abrir</button></Dialog.Trigger>'));
    expect(found('inertControl')).toEqual([]);
  });

  it('un <button type="button"> no envía el formulario: sin onClick no hace nada', () => {
    const page = (body: string) => ({ 'package.json': packageJson(['react', 'react-dom']), [FILE]: `export const Save = () => ${body};\n` });
    write(page('<form><button type="button">Exportar</button></form>'));
    expect(found('inertControl')).toEqual([`${FILE}:1`]);
    for (const body of ['<button type="submit">Enviar</button>', '<button type="button" onClick={save}>Guardar</button>', '<button type="button" popoverTarget="menu">Menú</button>', '<button type={kind}>Enviar</button>', '<Dialog.Trigger asChild><button type="button">Abrir</button></Dialog.Trigger>']) {
      write(page(body));
      expect(found('inertControl')).toEqual([]);
    }
  });
});
