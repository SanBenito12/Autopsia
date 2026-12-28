import { beforeEach, describe, expect, it } from 'vitest';
import { Case, check, found, write } from './helpers/cases';

/** Sesiones, contraseñas y conexiones que quedan al alcance de otros. */
describe('sesiones y contraseñas', () => {
  const prisma = "import { PrismaClient } from '@prisma/client'; import bcrypt from 'bcrypt'; const prisma = new PrismaClient();";
  const hono = "import { Hono } from 'hono'; import { cors } from 'hono/cors'; import { setCookie } from 'hono/cookie'; export const app = new Hono();";
  it.each<Case>([
    { code: 'expiredSession', certainty: 'confirmed', head: 'declare class Base { constructor(options: object); }',
      bad: 'export class Strategy extends Base { constructor() { super({ ignoreExpiration: true }); } }',
      good: ['export class Strategy extends Base { constructor() { super({ ignoreExpiration: false }); } }', 'export const refreshSession = (verify: (options: object) => void) => verify({ ignoreExpiration: true });'] },
    { code: 'endlessSession', certainty: 'probable', head: "import jwt from 'jsonwebtoken'; declare const key: string;",
      bad: 'export const sign = (id: string) => jwt.sign({ id }, key);',
      good: ["export const sign = (id: string) => jwt.sign({ id }, key, { expiresIn: '1h' });", 'export const sign = (id: string, exp: number) => jwt.sign({ id, exp }, key);', 'export const sign = (id: string, options: object) => jwt.sign({ id }, key, options);'] },
    { code: 'exposedCookie', certainty: 'probable', head: hono,
      bad: "app.get('/x', (c) => { setCookie(c, 'session', 'abc', { httpOnly: false, secure: true }); return c.text('ok'); });",
      good: ["app.get('/x', (c) => { setCookie(c, 'session', 'abc', { httpOnly: true, secure: true }); return c.text('ok'); });", "app.get('/x', (c) => { setCookie(c, 'theme', 'dark'); return c.text('ok'); });", "app.get('/x', (c) => { setCookie(c, 'csrf_token', 'abc'); return c.text('ok'); });"] },
    { code: 'exposedCookie', certainty: 'probable', head: 'declare const isProduction: boolean;',
      bad: "export const optionsFor = () => { const options = { httpOnly: false, secure: isProduction, path: '/' }; return { refresh_token: options }; };",
      good: ["export const optionsFor = () => { const options = { httpOnly: true, secure: isProduction, path: '/' }; return { refresh_token: options }; };"] },
    { code: 'openCors', certainty: 'confirmed', head: 'declare const app: { enableCors(options: object): void }; declare const list: string[];',
      bad: 'app.enableCors({ origin: true, credentials: true });', good: ['app.enableCors({ origin: list, credentials: true });', 'app.enableCors({ origin: true });'] },
    { code: 'openCors', certainty: 'confirmed', head: 'declare const app: { enableCors(options: object): void };',
      bad: 'app.enableCors({ origin: (origin: string, done: (e: null, ok: boolean) => void) => done(null, true), credentials: true });',
      good: ['app.enableCors({ origin: (origin: string, done: (e: null, ok: boolean) => void) => done(null, origin === "https://example.com"), credentials: true });'] },
    { code: 'weakHash', certainty: 'confirmed', head: "import { createHash } from 'node:crypto';",
      bad: "export const hash = (password: string) => createHash('md5').update(password).digest('hex');",
      good: ["export const hash = (file: string) => createHash('md5').update(file).digest('hex');"] },
    { code: 'weakHash', certainty: 'probable', head: prisma,
      bad: 'export const hash = (password: string) => bcrypt.hash(password, 4);', good: ['export const hash = (password: string) => bcrypt.hash(password, 12);'] },
    { code: 'plainPassword', certainty: 'probable', head: prisma,
      bad: 'export const register = async (input: { email: string; password: string }) => { await prisma.user.create({ data: { email: input.email, password: input.password } }); };',
      good: [
        'export const register = async (input: { email: string; password: string }) => { const password = await bcrypt.hash(input.password, 12); await prisma.user.create({ data: { email: input.email, password } }); };',
        'export const register = async (input: { email: string; password: string }) => { input.password = await bcrypt.hash(input.password, 12); await prisma.user.create({ data: { email: input.email, password: input.password } }); };',
      ] },
    { code: 'looseTls', certainty: 'probable', head: "import https from 'node:https';",
      bad: 'export const agent = new https.Agent({ rejectUnauthorized: false });', good: ["export const agent = process.env.NODE_ENV === 'development' ? new https.Agent({ rejectUnauthorized: false }) : undefined;"] },
    { code: 'leakedStack', certainty: 'probable', head: hono,
      bad: "app.onError((err, c) => c.json({ message: 'No se pudo', stack: err.stack }, 500));", good: ["app.onError((err, c) => c.json({ message: 'No se pudo', stack: process.env.NODE_ENV === 'development' ? err.stack : undefined }, 500));"] },
    { code: 'loggedSecret', certainty: 'probable',
      bad: "export const login = (email: string, password: string) => { console.log('login', email, password); };",
      good: ["export const login = (email: string, password: string) => { console.log('login', email, password.length > 0); };", "export const login = (email: string, fcmToken: string) => { console.log('push', fcmToken); };", "export const login = (password: string) => { if (__DEV__) console.log(password); };"] },
    { code: 'plainStore', certainty: 'probable', head: "import { createMMKV } from 'react-native-mmkv';",
      bad: "const storage = createMMKV({ id: 'auth' }); export const save = (value: string) => { storage.set('auth.token', value); };",
      good: ["declare const key: string; const storage = createMMKV({ id: 'auth', encryptionKey: key }); export const save = (value: string) => { storage.set('auth.token', value); };", "const storage = createMMKV({ id: 'ui' }); export const save = (value: string) => { storage.set('theme', value); };"] },
    { code: 'hardcodedSecret', certainty: 'probable', head: "import { MMKV } from 'react-native-mmkv';",
      bad: "export const storage = new MMKV({ id: 'app', encryptionKey: 'mi-clave' });", good: ["export const storage = (encryptionKey: string) => new MMKV({ id: 'app', encryptionKey });"] },
  ])('$code: $bad', (entry) => check('src/any.ts', ['hono', '@prisma/client', 'bcrypt', 'jsonwebtoken', 'react-native-mmkv'], entry));

  it('en un script o en una prueba, borrar todo o fiarse del servidor local es normal', () => {
    const text = "import https from 'node:https';\nexport const agent = new https.Agent({ rejectUnauthorized: false });\nexport const order = (codes: number[]) => codes.map((code) => code).sort();\n";
    write({ 'package.json': { dependencies: { hono: '*' } }, 'scripts/probe.ts': text, 'test/api.e2e-spec.ts': text });
    expect([...found('looseTls'), ...found('textSort')]).toEqual([]);
  });
});

describe('Nest', () => {
  const stock = "import { Injectable } from '@nestjs/common';\n@Injectable()\nexport class StockService { all() { return []; } }\n";
  const orders = "import { Controller, Get } from '@nestjs/common';\nimport { StockService } from '../stock/stock.service';\n@Controller('orders')\nexport class OrdersController {\n  constructor(private readonly stock: StockService) {}\n  @Get() list() { return this.stock.all(); }\n}\n";
  const module = (options: string, extra = '') => `import { Global, Module, forwardRef } from '@nestjs/common';\n${extra}\n@Module({ ${options} })\nexport class NAME {}\n`;
  const project = (ordersOptions: string, stockOptions: string, extra = '') => {
    const imports = "import { OrdersController } from './orders.controller';\nimport { StockService } from '../stock/stock.service';\nimport { StockModule } from '../stock/stock.module';\nimport { ConfigModule } from '@nestjs/config';";
    write({
      'package.json': { dependencies: { '@nestjs/common': '*', '@nestjs/config': '*' } },
      'tsconfig.json': { compilerOptions: { strict: true, experimentalDecorators: true, module: 'commonjs', target: 'es2022', types: [] } },
      'src/stock/stock.service.ts': stock,
      'src/stock/stock.module.ts': module(stockOptions, `import { StockService } from './stock.service';\n${extra}`).replace('NAME', 'StockModule'),
      'src/orders/orders.controller.ts': orders,
      'src/orders/orders.module.ts': module(ordersOptions, imports).replace('NAME', 'OrdersModule'),
    });
    return found('unprovidedService');
  };
  const missing = ['src/orders/orders.controller.ts:5 confirmed'];

  it('avisa si el módulo no tiene el servicio que piden sus clases', () => {
    expect(project('controllers: [OrdersController]', 'providers: [StockService], exports: [StockService]')).toEqual(missing);
    expect(project('imports: [StockModule], controllers: [OrdersController]', 'providers: [StockService]')).toEqual(missing);
  });

  it.each([
    ['lo crea él mismo', 'controllers: [OrdersController], providers: [StockService]', 'providers: [StockService]', ''],
    ['importa el módulo que lo exporta', 'imports: [StockModule], controllers: [OrdersController]', 'providers: [StockService], exports: [StockService]', ''],
    ['lo importa con forwardRef', 'imports: [forwardRef(() => StockModule)], controllers: [OrdersController]', 'providers: [StockService], exports: [StockService]', ''],
    ['lo da otra clase en su lugar', 'controllers: [OrdersController], providers: [{ provide: StockService, useValue: {} }]', 'providers: []', ''],
    ['el módulo es global', 'controllers: [OrdersController]', 'providers: [StockService], exports: [StockService]', '@Global()'],
    ['una lista se arma al ejecutar', 'imports: [...[StockModule]], controllers: [OrdersController]', 'providers: [StockService]', ''],
    ['junto a módulos de otros paquetes', 'imports: [ConfigModule.forRoot(), StockModule], controllers: [OrdersController]', 'providers: [StockService], exports: [StockService]', ''],
  ])('no avisa cuando %s', (_name, ordersOptions, stockOptions, extra) => {
    expect(project(ordersOptions, stockOptions, extra)).toEqual([]);
  });

  it('una respuesta con una promesa dentro llega vacía', () => {
    check('src/any.ts', ['@nestjs/common'], { code: 'promiseResponse', certainty: 'confirmed',
      head: "import { Controller, Get } from '@nestjs/common'; declare const service: { all(): Promise<string[]> };",
      bad: "@Controller('x') export class X { @Get() async list() { const data = service.all(); return { message: 'ok', data }; } }",
      good: ["@Controller('x') export class X { @Get() async list() { const data = await service.all(); return { message: 'ok', data }; } }"] });
  });
});

describe('Astro', () => {
  beforeEach(() => write({ 'package.json': { dependencies: { astro: '*' } } }));

  it('un onClick en una etiqueta no llega al navegador', () => {
    write({ 'src/pages/index.astro': "---\nconst name = 'x';\n---\n<button onClick={() => alert(name)}>Hola</button>\n<p class=\"a\">onClick={nada}</p>\n" });
    expect(found('deadClick')).toEqual(['src/pages/index.astro:4 confirmed']);
  });

  it('Astro.redirect sin return no lleva a ninguna parte', () => {
    write({ 'src/pages/index.astro': "---\nconst user = Astro.locals.user;\nif (!user) { Astro.redirect('/login'); }\nif (!user) return Astro.redirect('/login');\n---\n<p>Privado</p>\n" });
    expect(found('lostResponse')).toEqual(['src/pages/index.astro:3 confirmed']);
  });
});
