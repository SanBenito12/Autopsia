import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initProject, scanProject } from '../src/api';
import { validateConfig } from '../src/domain/config-validation';
import { matchesPath } from '../src/domain/rules/route-path';
import { AutopsiaConfig, ContractConfig, ScanResult } from '../src/domain/types';

let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-backend-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}
const install = (...names: string[]) => write({ 'package.json': JSON.stringify({ dependencies: Object.fromEntries(names.map((name) => [name, '*'])) }) });

function scan(contracts?: ContractConfig[]): ScanResult {
  if (contracts) {
    const { config } = initProject(root, false, { dryRun: true });
    write({ 'autopsia.config.json': JSON.stringify({ ...config, contracts }) });
  }
  const outcome = scanProject(root, { detect: true });
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.result;
}
const found = (rule: string, result = scan()) =>
  result.violations.filter((v) => v.rule === rule).map((v) => `${v.file.replace(/\\/g, '/')}:${v.line} ${v.message.split(' · ')[0]}`);

const validates: ContractConfig = { name: 'Toda ruta valida', validates: ['body'] };
const session: ContractConfig = { name: 'Solo con sesión', routes: ['/api/*'], except: ['/api/login'], uses: ['requireAuth'] };

describe('preset backend', () => {
  it('propone capas por carpeta y prohíbe los datos en las rutas solo si alguien más los lleva', () => {
    install('hono', 'pg');
    write({
      'src/index.ts': '', 'src/env.ts': 'export const env = 1;', 'src/routes/users.ts': "import { Pool } from 'pg';\nexport const pool = new Pool();\n",
      'src/db/client.ts': 'export const db = 1;',
    });
    const alone = initProject(root, false, { dryRun: true }).config;
    expect(alone?.layers.map((layer) => layer.name)).toEqual(['routes', 'database', 'shared', 'composition']);
    expect(alone?.layers[0].allowedDependencies).toEqual(['shared', 'database']);
    expect(alone?.layers[2].files).toEqual(['src/env.ts']);
    expect(alone?.noDirectDataAccessIn).toEqual([]);

    write({ 'src/services/users.ts': 'export const list = 1;' });
    expect(initProject(root, false, { dryRun: true }).config?.layers[0].allowedDependencies).toEqual(['services', 'shared']);
    expect(found('direct-data-access')).toEqual(['src/routes/users.ts:1 Acceso directo a datos/red ("pg") en capa "routes"']);
  });

  it('traer solo enumeraciones, tipos o errores no es pedir datos', () => {
    install('hono', 'axios', '@prisma/client');
    write({
      'src/index.ts': '', 'src/services/users.ts': 'export const list = 1;',
      'src/routes/state.ts': "import { Prisma, TaskStatus } from '@prisma/client';\nexport const states = [TaskStatus.DONE, Prisma.sql];\n",
      'src/routes/errors.ts': "import { isAxiosError } from 'axios';\nexport const isNetwork = (error: unknown) => isAxiosError(error);\n",
      'src/routes/direct.ts': "import { PrismaClient, TaskStatus } from '@prisma/client';\nexport const all = new PrismaClient().task.findMany({ where: { status: TaskStatus.DONE } });\n",
      'src/routes/whole.ts': "import axios, { isAxiosError } from 'axios';\nexport const get = () => axios.get('https://example.com').catch(isAxiosError);\n",
    });
    expect(found('direct-data-access')).toEqual([
      'src/routes/direct.ts:1 Acceso directo a datos/red ("@prisma/client") en capa "routes"',
      'src/routes/whole.ts:1 Acceso directo a datos/red ("axios") en capa "routes"',
    ]);
  });

  it('un token de ejemplo en la documentación no es un secreto; una clave de servicio, sí', () => {
    install('@nestjs/core', '@nestjs/swagger');
    const token = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJlbWFpbCI6ImFuYUBleGFtcGxlLmNvbSJ9', 'c2lnbmF0dXJlLXNpbi12YWxvcg'].join('.');
    write({ 'src/reset.dto.ts': `import { ApiProperty } from '@nestjs/swagger';\nexport class Reset {\n  @ApiProperty({ example: '${token}' })\n  token: string;\n  @ApiProperty({ example: '${['sk', 'live'].join('_')}_51H8abcdefGHIJKLmnopQRST' })\n  key: string;\n}\nexport const session = '${token}';\n` });
    expect(scan().violations.filter(({ diagnostic }) => diagnostic?.message.code === 'rule.hardcodedSecret').map(({ line }) => line)).toEqual([5, 8]);
  });

  it('en un proyecto por módulos lee la capa en el nombre del archivo', () => {
    install('@nestjs/core');
    write({
      'src/main.ts': '', 'src/app.controller.ts': 'export const a = 1;',
      'src/users/users.controller.ts': "import { repo } from './users.repository';\nexport const c = repo;\n",
      'src/users/users.service.ts': 'export const s = 1;', 'src/users/users.repository.ts': 'export const repo = 1;',
      'src/orders/service.ts': 'export const o = 1;',
    });
    const result = scan();
    expect(result.analysis?.unclassifiedFiles).toBe(0);
    expect(result.filesByLayer).toEqual({ routes: 2, services: 2, repositories: 1, composition: 1 });
    expect(found('dependency-direction', result)).toEqual(['src/users/users.controller.ts:1 Capa "routes" no puede depender de "repositories"']);
  });

  it('reconoce las piezas de un proyecto de Nest y lo que lo rodea', () => {
    install('@nestjs/core', '@prisma/client');
    write({
      'src/main.ts': 'export const m = 1;', 'src/app.module.ts': 'export class AppModule {}',
      'src/orders/orders.module.ts': 'export class OrdersModule {}', 'src/orders/orders.service.ts': 'export const s = 1;',
      'src/orders/interfaces/orders.service.interface.ts': 'export interface OrdersService { a: 1 }', 'src/orders/orders.mapper.ts': 'export const m = 1;',
      'src/orders/orders.processor.ts': 'export const p = 1;', 'src/orders/orders.queue.ts': 'export const q = 1;', 'src/orders/orders.gateway.ts': 'export const g = 1;',
      'src/orders/handlers/order-paid.handler.ts': 'export const h = 1;', 'src/common/decorators/user.decorator.ts': 'export const d = 1;',
      'src/services/prisma/prisma.service.ts': 'export const p = 1;', 'prisma/seed.ts': 'export const s = 1;', 'vite.config.ts': 'export default {};',
    });
    const { analysis, filesByLayer, graph } = scan();
    expect(analysis).toMatchObject({ unclassifiedFiles: 0, ambiguousFiles: 0 });
    expect(filesByLayer).toEqual({ routes: 1, jobs: 1, middleware: 1, services: 4, schemas: 2, composition: 5 });
    expect(graph.find(({ path: file }) => file.includes('order-paid'))?.layer).toBe('services');
  });

  it('solo escribe contratos cuando sabe leer las rutas', () => {
    write({ 'src/routes/a.ts': 'export const a = 1;' });
    const contractsWith = (name: string) => { install(name); return initProject(root, false, { dryRun: true }).config; };
    expect(contractsWith('hono')?.contracts).toEqual([{ name: expect.any(String), validates: ['body'] }]);
    expect(contractsWith('fastify')?.contracts).toBeUndefined();
    expect(contractsWith('react-dom')?.contracts).toBeUndefined();
  });
});

describe('contracts: datos validados', () => {
  beforeEach(() => install('hono', 'express'));

  it('distingue validar en la ruta, en el código, en otro archivo y no validar', () => {
    write({
      'src/services/users.ts': [
        "import type { Context } from 'hono';", "import { z } from 'zod';",
        'export const save = (input: unknown) => z.object({}).parse(input);',
        'export const store = (input: unknown) => input;',
        'export async function create(c: Context) { const { name } = await c.req.json(); return c.json({ name }); }',
      ].join('\n'),
      'src/routes/users.ts': [
        "import { Hono } from 'hono';", "import { zValidator } from '@hono/zod-validator';", "import { create, save, store } from '../services/users';",
        'export const users = new Hono()',
        "  .post('/middleware', zValidator('json', schema), async (c) => c.json(await c.req.json()))",
        "  .post('/parse', async (c) => c.json(schema.parse(await c.req.json())))",
        "  .post('/after', async (c) => { const body = await c.req.json(); return c.json(schema.safeParse(body)); })",
        "  .post('/service', async (c) => { const body = await c.req.json(); return c.json(save(body)); })",
        "  .post('/log', async (c) => { console.log(await c.req.json()); return c.text('ok'); })",
        "  .get('/', (c) => c.json(c.req.query('page')))",
        "  .post('/raw', async (c) => { const body = await c.req.json(); return c.json(store(body)); })",
        "  .post('/wrong', zValidator('query', schema), async (c) => c.json(await c.req.parseBody()))",
        "  .post('/json', async (c) => c.json(JSON.parse(await c.req.text())))",
        "  .post('/elsewhere', create);",
      ].join('\n'),
    });
    expect(found('contracts', scan([validates]))).toEqual([
      'src/routes/users.ts:11 POST /raw usa body sin validar', 'src/routes/users.ts:12 POST /wrong usa body sin validar',
      'src/routes/users.ts:13 POST /json usa body sin validar', 'src/routes/users.ts:14 POST /elsewhere usa body sin validar',
    ].sort((a, b) => Number(b.match(/:(\d+)/)?.[1]) - Number(a.match(/:(\d+)/)?.[1])));
    expect(found('contracts', scan([{ name: 'q', validates: ['query'] }]))).toEqual(['src/routes/users.ts:10 GET / usa query sin validar']);
  });

  it('lee rutas OpenAPI: lo que declara request ya está validado', () => {
    write({
      'src/routes/tasks.ts': [
        "import { OpenAPIHono, createRoute } from '@hono/zod-openapi';",
        "const create = createRoute({ method: 'post', path: '/tasks/{id}', request: { body: schema } });",
        "const patch = createRoute({ method: 'patch', path: '/tasks/{id}' });",
        'export const tasks = new OpenAPIHono();',
        'tasks.openapi(create, async (c) => c.json(await c.req.json()));',
        'tasks.openapi(patch, async (c) => c.json(await c.req.json()));',
      ].join('\n'),
    });
    expect(found('contracts', scan([validates]))).toEqual(['src/routes/tasks.ts:6 PATCH /tasks/:id usa body sin validar']);
  });

  it('entiende Express: middleware, destructuring y controladores de clase', () => {
    write({
      'src/controllers/users.ts': [
        'export class UsersController {', '  create(req: any, res: any) { this.save(req); res.end(); }',
        '  save(req: any) { return req.body.name; }', '}',
      ].join('\n'),
      'src/routes/users.ts': [
        "import { Router } from 'express';", "import { UsersController } from '../controllers/users';",
        'const router = Router();', 'const controller = new UsersController();',
        "router.post('/a', validateBody(schema), (req, res) => res.json(req.body));",
        "router.post('/b', (req, res) => { const { body } = req; res.json(body); });",
        "router.post('/c', controller.create.bind(controller));",
        "router.post('/d', asyncHandler(async ({ body }, res) => res.json(schema.parse(body))));",
        'export default router;',
      ].join('\n'),
    });
    expect(found('contracts', scan([validates]))).toEqual(['src/routes/users.ts:6 POST /b usa body sin validar', 'src/routes/users.ts:7 POST /c usa body sin validar']);
  });
});

describe('contracts: middleware obligatorio', () => {
  beforeEach(() => install('hono'));

  it('sigue montajes, prefijos y el orden en que se registra', () => {
    write({
      'src/middleware/auth.ts': 'export const requireAuth = async (c: any, next: any) => { await next(); };\n',
      'src/routes/users.ts': "import { Hono } from 'hono';\nconst users = new Hono();\nusers.get('/', (c) => c.text(''));\nexport default users;\n",
      'src/routes/index.ts': "export { admin } from './admin';\nexport { default as users } from './users';\n",
      'src/routes/admin.ts': "import { Hono } from 'hono';\nexport const admin = new Hono();\nadmin.get('/stats', (c) => c.text(''));\n",
      'src/index.ts': [
        "import { Hono } from 'hono';", "import { requireAuth } from './middleware/auth';", "import { admin, users } from './routes';",
        "const app = new Hono().basePath('/api');", "app.post('/login', (c) => c.text(''));", "app.get('/early', (c) => c.text(''));",
        "app.get('/inline', requireAuth, (c) => c.text(''));", "app.route('/users', users);", "app.use('/admin/*', requireAuth);", "app.route('/admin', admin);",
        "app.use(requireAuth);", "app.get('/late', (c) => c.text(''));", 'export default app;',
      ].join('\n'),
    });
    expect(found('contracts', scan([session])).sort()).toEqual([
      'src/index.ts:6 GET /api/early no pasa por requireAuth', 'src/routes/users.ts:3 GET /api/users no pasa por requireAuth',
    ]);
  });

  it('cuenta el middleware de una fábrica, de una lista de rutas y de un router hermano', () => {
    write({
      'src/lib/create-app.ts': "import { Hono } from 'hono';\nexport function createApp() {\n  const app = new Hono();\n  app.use(requireAuth);\n  return app;\n}\n",
      'src/routes/a.ts': `import { Hono } from 'hono';\nexport const a = new Hono()${".get('/x', (c) => c.text(''))".repeat(12)};\n`,
      'src/index.ts': "import { createApp } from './lib/create-app';\nimport { a } from './routes/a';\nconst app = createApp();\nconst list = [a] as const;\nlist.forEach((route) => app.route('/api', route));\n",
      'src/server.ts': [
        "import { Hono } from 'hono';", 'const guard = new Hono();', "guard.use('/posts/*', async (c, next) => requireAuth(c, next));",
        "const posts = new Hono().get('/posts', (c) => c.text('')).get('/open', (c) => c.text(''));",
        'const api = new Hono();', "api.route('/api', guard);", "api.route('/api', posts);",
      ].join('\n'),
    });
    expect(found('contracts', scan([session]))).toEqual(['src/server.ts:4 GET /api/open no pasa por requireAuth']);
  });

  it('avisa si un contrato no alcanza a ninguna ruta y respeta las excepciones documentadas', () => {
    write({
      'src/index.ts': "import { Hono } from 'hono';\nconst app = new Hono();\n// autopsia-ignore-next-line contracts -- pública a propósito\napp.get('/api/health', (c) => c.text(''));\n",
    });
    const result = scan([session, { name: 'Admin', routes: ['/admin/*'], uses: ['isAdmin'] }]);
    expect(found('contracts', result)).toEqual([]);
    expect(result.suppressedCount).toBe(1);
    expect(result.configWarnings?.map((w) => w.message)).toEqual(['El contrato «Admin» no coincide con ninguna ruta de Hono o Express: no está protegiendo nada']);
  });

  it.each([['*', '/', true], ['/a/*', '/a', true], ['/a/*', '/ab', false], ['/a/*/c', '/a/b/c', true], ['/a/*/c', '/a/b/d/c', false], ['/a.b', '/axb', false]])(
    'el patrón %s con %s da %s', (pattern, target, expected) => { expect(matchesPath(pattern, target)).toBe(expected); });

  it('rechaza contratos mal escritos', () => {
    const base: AutopsiaConfig = { layers: [{ name: 'a', patterns: ['a/*'] }], dataAccessModules: [], noDirectDataAccessIn: [] };
    const codes = (contracts: unknown) => validateConfig({ ...base, contracts } as AutopsiaConfig).map((issue) => issue.diagnostic?.message.code);
    expect(codes([validates, session])).toEqual([]);
    for (const wrong of [{}, [{ name: 'x' }], [{ validates: ['body'] }], [{ name: 'x', validates: ['cuerpo'] }], [{ name: 'x', uses: [] }], [null]]) {
      expect(codes(wrong)).toEqual(['config.contracts']);
    }
  });
});

describe('security en el servidor', () => {
  const lines = (code: string[], head: string[] = []) => {
    write({ 'src/routes/a.ts': [...head, ...code].join('\n') });
    return found('security').map((entry) => Number(entry.match(/:(\d+)/)?.[1]) - head.length);
  };
  beforeEach(() => install('hono'));

  it('SQL: marca valores dentro del texto y acepta parámetros, plantillas sql y constantes', () => {
    expect(lines([
      'db.query(`SELECT * FROM users WHERE id = ${id}`);', "db.query('DELETE FROM users WHERE id = ' + id);",
      'const text = `UPDATE users SET name = ${name}`; db.execute(text);',
      "db.query('SELECT * FROM users WHERE id = $1', [id]);", 'db.execute(sql`SELECT * FROM users WHERE id = ${id}`);',
      "db.query(`SELECT * FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids);", 'db.query(`SELECT * FROM users LIMIT ${10}`);',
      'db.query(`SELECT * FROM ${tableName}`);', 'log(`select ${id}`);',
    ], ['declare const id: string, name: string, ids: string[], tableName: string, db: any, sql: any, log: any;'])).toEqual([1, 2, 3]);
  });

  it('comandos, archivos, redirecciones y peticiones que decide el usuario', () => {
    expect(lines([
      'exec(`convert ${name}`);', "exec('ls');", "execFile('convert', [name]);",
      "app.get('/a', (c) => c.redirect(c.req.query('next')));", "app.get('/b', (c) => c.redirect(`/users/${c.req.param('id')}`));",
      "app.get('/c', async (c) => { const url = c.req.query('url'); return fetch(url); });", "app.get('/d', () => fetch('https://api.dev'));",
      "app.get('/e', (c) => readFile(join('files', c.req.param('name'))));", "app.get('/f', () => readFile('a.txt'));",
    ], ["import { exec, execFile } from 'node:child_process';\ndeclare const name: string, app: any, readFile: any, join: any;"]).map((line) => line - 1)).toEqual([1, 4, 6, 8]);
  });

  it('CORS abierto con credenciales, claves escritas y tokens sin comprobar', () => {
    expect(lines([
      "cors({ origin: '*', credentials: true });", 'cors({ origin: (origin) => origin, credentials: true });', "cors({ origin: '*' });", "cors({ origin: 'https://a.dev', credentials: true });",
      "const key = process.env.JWT_SECRET ?? 'dev';", "const port = process.env.PORT ?? '3000';", "const empty = process.env.API_TOKEN || '';",
      "sign(user, 'clave');", 'sign(user, key);', "jwt({ secret: 'clave' });", 'decode(token);',
    ], ["import { decode, sign } from 'hono/jwt';"])).toEqual([1, 2, 5, 8, 10, 11]);
    expect(lines(['decode(token);', 'await verify(token, key);'], ["import { decode, verify } from 'hono/jwt';"])).toEqual([]);
  });

  it('en el cliente es normal leer un token sin comprobarlo', () => {
    install('react-native');
    expect(lines(['jwtDecode(token);'], ["import { jwtDecode } from 'jwt-decode';"])).toEqual([]);
  });
});
