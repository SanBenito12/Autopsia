import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanProject } from '../src/api';
import { publishedRoutes } from '../src/domain/rules/contracts';
import { ScanResult } from '../src/domain/types';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-nest-'));
  write({ 'package.json': JSON.stringify({ dependencies: { '@nestjs/core': '*', '@nestjs/common': '*', '@nestjs/swagger': '*', 'class-validator': '*' } }) });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}
function scan(): ScanResult {
  const outcome = scanProject(root, { detect: true });
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.result;
}
const routes = () => publishedRoutes(scan().graph).map(({ method, fullPath }) => `${method} ${fullPath}`);
const codes = (result = scan()) => result.violations.filter((v) => ['release-ready', 'broken-flow', 'circular-deps'].includes(v.rule))
  .map((v) => `${v.diagnostic?.message.code.slice(5)} ${v.diagnostic?.message.params.p0 ?? ''}`);

const NEST = "import { Body, Controller, Get, Module, Param, Patch, Post, Query, UseGuards, UsePipes } from '@nestjs/common';\n";
const main = (setup = '') => `import { NestFactory } from '@nestjs/core';\nimport { ValidationPipe, VersioningType } from '@nestjs/common';\nimport { AppModule } from './app.module';\nasync function bootstrap() {\n  const app = await NestFactory.create(AppModule);\n  ${setup}\n  await app.listen(3000);\n}\nbootstrap();\n`;
const module = (names: string, imports: string, extra = '') => `${NEST}${imports}\n@Module({ controllers: [${names}], ${extra} })\nexport class AppModule {}\n`;
const DTO = "import { IsString } from 'class-validator';\nexport class CreateOrderDto {\n  @IsString()\n  name: string;\n}\n";
const controller = (body: string, imports = '', decorators = '') => `${NEST}import { CreateOrderDto } from './order.dto';\n${imports}\n${decorators}\n@Controller('orders')\nexport class OrdersController {\n${body}\n}\n`;
const app = (body: string, { setup = '', imports = '', decorators = '', extra = '', dto = DTO } = {}) => write({
  'src/main.ts': main(setup), 'src/order.dto.ts': dto, 'src/orders.controller.ts': controller(body, imports, decorators),
  'src/app.module.ts': module('OrdersController', "import { APP_GUARD } from '@nestjs/core';\nimport { OrdersController } from './orders.controller';", extra),
});

describe('rutas de NestJS', () => {
  it('lee verbo, prefijo global y versión', () => {
    app("  @Get() list() {}\n  @Get(':id') one(@Param('id') id: string) {}\n  @Post(['new', 'add']) add() {}", { setup: "app.setGlobalPrefix('api');\n  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });" });
    expect(routes()).toEqual(['GET /api/v1/orders', 'GET /api/v1/orders/:id', 'POST /api/v1/orders/new', 'POST /api/v1/orders/add']);
  });

  it('una versión que no va en la URL no la cambia, y un script que no escucha no publica nada', () => {
    app('  @Get() list() {}', { setup: "app.enableVersioning({ type: VersioningType.HEADER, header: 'v' });" });
    write({ 'prisma/seed.ts': "import { NestFactory } from '@nestjs/core';\nNestFactory.createApplicationContext(class {}).then(() => {}, () => {});\n" });
    expect(routes()).toEqual(['GET /orders']);
  });
});

describe('quién puede llamar', () => {
  const PIPE = 'app.useGlobalPipes(new ValidationPipe({ whitelist: true }));';
  const create = '  @Post() create(@Body() dto: CreateOrderDto) { return dto; }';

  it('avisa una vez si ninguna ruta tiene guard; limitar peticiones no lo es', () => {
    app(create, { setup: PIPE, decorators: '@UseGuards(ThrottlerGuard)', imports: 'declare class ThrottlerGuard {}' });
    expect(codes()).toEqual(['openApi POST /orders']);
  });

  it('un guard global, en la clase, en el método o dentro de un decorador propio protege la ruta', () => {
    const guard = 'declare class JwtAuthGuard {}';
    app(create, { setup: PIPE, extra: 'providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }]' });
    expect(codes()).toEqual([]);
    app(create, { setup: PIPE, decorators: '@UseGuards(JwtAuthGuard)', imports: guard });
    expect(codes()).toEqual([]);
    app(`  @Auth()\n${create}`, { setup: PIPE, imports: "import { Auth } from './auth.decorator';" });
    write({ 'src/auth.decorator.ts': `import { applyDecorators, UseGuards } from '@nestjs/common';\n${guard}\nexport const Auth = () => applyDecorators(UseGuards(JwtAuthGuard));\n` });
    expect(codes()).toEqual([]);
  });

  it('señala la que quedó abierta y respeta la que se declara pública', () => {
    const guard = "declare class JwtAuthGuard {}\nconst Public = () => SetMetadata('isPublic', true);\nimport { SetMetadata } from '@nestjs/common';";
    app(`  @UseGuards(JwtAuthGuard)\n${create}\n  @Public()\n  @Post('quote') quote(@Body() dto: CreateOrderDto) {}\n  @Patch(':id') edit(@Body() dto: CreateOrderDto) {}`, { setup: PIPE, imports: guard });
    expect(codes()).toEqual(['openRoute PATCH /orders/:id']);
  });
});

describe('datos que recibe', () => {
  const guarded = { extra: 'providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }]' };
  const PIPE = { ...guarded, setup: 'app.useGlobalPipes(new ValidationPipe());' };

  it('sin ValidationPipe un DTO no comprueba nada', () => {
    app('  @Post() create(@Body() dto?: CreateOrderDto) {}', guarded);
    expect(codes()).toEqual(['unvalidatedBody POST /orders']);
    app('  @Post() create(@Body() dto?: CreateOrderDto) {}', PIPE);
    expect(codes()).toEqual([]);
  });

  it('una interfaz, una lista o un campo suelto llegan sin comprobar; un pipe propio sí los mira', () => {
    app("  @Post('a') a(@Body() dto: Raw) {}\n  @Post('b') b(@Body() dtos: CreateOrderDto[]) {}\n  @Post('c') c(@Body('name') name: string) {}\n  @Post('d') d(@Body(new ZodPipe()) dto: Raw) {}\n  @UsePipes(new ZodPipe())\n  @Post('e') e(@Body() dto: Raw) {}",
      { ...PIPE, imports: 'interface Raw { a: 1 }\ndeclare class ZodPipe {}' });
    expect(codes()).toEqual(['unvalidatedBody POST /orders/a', 'unvalidatedBody POST /orders/b', 'unvalidatedBody POST /orders/c']);
  });

  it('busca campos sin regla solo en los DTOs que recibe la API, también los heredados y anidados', () => {
    const dto = `import { IsArray, IsString, ValidateNested } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
export class ItemDto {\n  @IsString()\n  sku: string;\n  amount: number;\n}
class BaseDto {\n  @IsString()\n  note: string;\n  @ApiProperty()\n  ref: string;\n}
export class CreateOrderDto extends BaseDto {\n  @IsArray()\n  items: ItemDto[];\n  @ValidateNested()\n  gift: ItemDto;\n}
export class OrderResponse {\n  @IsString()\n  id: string;\n  total: number;\n}\n`;
    app('  @Post() create(@Body() dto: CreateOrderDto) {}', { ...PIPE, dto });
    expect(codes().sort()).toEqual(['uncheckedField BaseDto.ref', 'uncheckedField ItemDto.amount', 'uncheckedNested CreateOrderDto.items']);
  });
});

describe('módulos', () => {
  it('un controlador sin registrar no publica sus rutas; uno sin rutas no importa', () => {
    app('  @Get() list() {}');
    write({
      'src/lost.controller.ts': `${NEST}@Controller('lost')\nexport class LostController {\n  @Get() list() {}\n}\n`,
      'src/empty.controller.ts': `${NEST}@Controller('empty')\nexport class EmptyController {}\n`,
    });
    const result = scan();
    expect(codes(result)).toEqual(['unregisteredController LostController']);
    expect(result.violations.find((v) => v.rule === 'broken-flow')).toMatchObject({ severity: 'error', confidence: 'confirmed' });
    write({ 'src/app.module.ts': module('...all', "import { OrdersController } from './orders.controller';\nimport { LostController } from './lost.controller';\nconst all = [OrdersController, LostController];") });
    expect(codes()).toEqual([]);
  });

  it('dos módulos que se importan entre sí: con forwardRef es una sugerencia; sin él, probable', () => {
    const cycle = (wrap: (name: string) => string) => {
      write({
        'src/a.module.ts': `import { Module, forwardRef } from '@nestjs/common';\nimport { BModule } from './b.module';\n@Module({ imports: [${wrap('BModule')}] })\nexport class AModule {}\n`,
        'src/b.module.ts': `import { Module, forwardRef } from '@nestjs/common';\nimport { AModule } from './a.module';\n@Module({ imports: [${wrap('AModule')}] })\nexport class BModule {}\n`,
      });
      return scan().violations.find((v) => v.rule === 'circular-deps')?.confidence;
    };
    expect(cycle((name) => `forwardRef(() => ${name})`)).toBe('suggestion');
    expect(cycle((name) => name)).toBe('probable');
  });
});
