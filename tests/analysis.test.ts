import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateConfig } from '../src/domain/config-validation';
import { computeAnalysisCoverage } from '../src/domain/coverage';
import { AutopsiaConfig } from '../src/domain/types';
import { buildGraph } from '../src/infrastructure/scanner';

let root: string;

const config: AutopsiaConfig = {
  strict: true,
  layers: [
    { name: 'presentation', patterns: ['src/presentation/*'], allowedDependencies: ['domain'] },
    { name: 'domain', patterns: ['src/domain/*'], allowedDependencies: [] },
  ],
  dataAccessModules: ['axios'],
  noDirectDataAccessIn: ['presentation'],
};

function write(rel: string, content: string): void {
  const target = path.join(root, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf-8');
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-analysis-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('dependencias completas del scanner', () => {
  it('marca llamadas calculadas como análisis incompleto, pero acepta templates literales', () => {
    write('src/domain/value.ts', 'export const value = 1;');
    write('src/presentation/screen.ts', 'const target = "../domain/value";\nimport(target);\nimport(`../domain/value`);');
    const coverage = computeAnalysisCoverage(buildGraph(root, config), config);
    expect(coverage.complete).toBe(false);
    expect(coverage.resolvedInternalDependencies).toBe(1);
    expect(coverage.issues).toContainEqual(expect.objectContaining({kind: 'unanalyzable-import', line: 2}));
  });
  it('un import a dist/ sin compilar no es un import roto; si dist/ existe, sí', () => {
    write('src/presentation/run.ts', "import { api } from '../../dist/api';\nimport { gone } from '../domain/gone';\nconsole.info(api, gone);\n");
    const broken = () => buildGraph(root, config).flatMap((node) => (node.dependencies ?? []).filter((d) => !d.resolved).map((d) => d.specifier));
    expect(broken()).toEqual(['../domain/gone']);
    write('dist/other.js', 'export {};\n');
    expect(broken()).toEqual(['../../dist/api', '../domain/gone']);
  });

  it('registra imports, reexports, require e import dinámico con línea', () => {
    write('src/domain/value.ts', 'export const value = 1;\n');
    write(
      'src/presentation/screen.ts',
      [
        "import { value } from '../domain/value';",
        "export { value as publicValue } from '../domain/value';",
        "const required = require('../domain/value');",
        "const lazy = import('../domain/value');",
      ].join('\n'),
    );

    const node = buildGraph(root, config).find((item) => item.path.endsWith('screen.ts'))!;
    expect(node.dependencies?.map((dependency) => dependency.kind)).toEqual([
      'import',
      're-export',
      'require',
      'dynamic-import',
    ]);
    expect(node.dependencies?.every((dependency) => dependency.resolved)).toBe(true);
    expect(node.dependencies?.map((dependency) => dependency.line)).toEqual([1, 2, 3, 4]);
  });

  it('marca imports internos rotos y no certifica el análisis', () => {
    write('src/presentation/screen.ts', "import { missing } from './missing';\n");
    const graph = buildGraph(root, config);
    const coverage = computeAnalysisCoverage(graph, config);

    expect(coverage.complete).toBe(false);
    expect(coverage.unresolvedInternalDependencies).toBe(1);
    expect(coverage.issues[0]).toMatchObject({
      kind: 'unresolved-import',
      file: path.join('src', 'presentation', 'screen.ts'),
      line: 1,
    });
  });

  it('no trata assets como dependencias arquitectónicas sin resolver', () => {
    write('src/presentation/screen.ts', "const logo = require('./logo.png');\n");
    const coverage = computeAnalysisCoverage(buildGraph(root, config), config);
    expect(coverage.unresolvedInternalDependencies).toBe(0);
    expect(coverage.complete).toBe(true);
  });

  it('una ruta dentro de node_modules es un paquete, aunque no esté instalado', () => {
    write('src/presentation/screen.ts', "import { chromium } from '../../desktop/node_modules/playwright';\nexport const run = chromium;\n");
    const graph = buildGraph(root, config);
    expect(computeAnalysisCoverage(graph, config).complete).toBe(true);
    expect(graph.flatMap((node) => node.externalImports)).toEqual(['../../desktop/node_modules/playwright']);
  });

  it('sigue los imports de Vite con parámetros, como ?worker, y avisa si el archivo no existe', () => {
    write('src/presentation/screen.ts', "import Task from './task.worker?worker';\nimport Inline from './task.worker.ts?worker&inline';\nimport logo from './logo.svg?url';\nimport Gone from './gone?worker';\nexport const all = [Task, Inline, logo, Gone];\n");
    write('src/presentation/task.worker.ts', 'self.onmessage = () => {};\n');
    const graph = buildGraph(root, config);
    const coverage = computeAnalysisCoverage(graph, config);
    expect(coverage.issues.map(({ message }) => message)).toEqual(['No se pudo resolver el import interno "./gone?worker"']);
    expect(graph.find((node) => node.path.endsWith('screen.ts'))?.dependencies.filter((d) => d.resolvedPath).map((d) => d.resolvedPath?.replace(/\\/g, '/'))).toEqual(['src/presentation/task.worker.ts', 'src/presentation/task.worker.ts']);
  });

  it('respeta rutas completas en ignore', () => {
    write('src/presentation/screen.ts', 'export const Screen = true;\n');
    write('src/legacy/old.ts', 'export const Old = true;\n');
    const graph = buildGraph(root, { ...config, ignore: ['src/legacy'] });
    expect(graph.map((node) => node.path)).toEqual([
      path.join('src', 'presentation', 'screen.ts'),
    ]);
  });

  it('ignora tests colocados junto al código de producción', () => {
    write('src/presentation/screen.ts', 'export const Screen = true;\n');
    write('src/presentation/screen.test.ts', "import './missing';\n");
    write('src/presentation/screen.spec.tsx', "import './missing';\n");
    const graph = buildGraph(root, config);
    expect(graph.map((node) => node.path)).toEqual([
      path.join('src', 'presentation', 'screen.ts'),
    ]);
  });
});

describe('validación y cobertura estricta', () => {
  it('no certifica un proyecto vacío', () => {
    const coverage = computeAnalysisCoverage([], config);
    expect(coverage.complete).toBe(false);
    expect(coverage.issues[0].kind).toBe('empty-project');
  });

  it.each([
    { strict: 'true' }, { ignore: [123] }, { dataAccessModules: [null] },
    { noDirectDataAccessIn: [123] }, { rules: [] },
    { layers: [{ name: 'domain', patterns: [123] }] },
    { layers: [{ name: 'domain', patterns: ['src/*'], forbiddenExternal: 'axios' }] },
  ])('rechaza campos inválidos: %j', (invalid) => {
    expect(validateConfig({ ...config, ...invalid } as unknown as AutopsiaConfig).length).toBeGreaterThan(0);
  });
  it('detecta capas inexistentes y reglas desconocidas', () => {
    const invalid = {
      ...config,
      layers: [{ name: 'domain', patterns: ['src/*'], allowedDependencies: ['missing'] }],
      rules: { invented: 'error' },
    } as unknown as AutopsiaConfig;
    const messages = validateConfig(invalid).map((issue) => issue.message);
    expect(messages.some((message) => message.includes('capa inexistente'))).toBe(true);
    expect(messages.some((message) => message.includes('Regla desconocida'))).toBe(true);
  });

  it('detecta archivos sin capa y coincidencias ambiguas', () => {
    write('src/shared/helper.ts', 'export const helper = true;\n');
    write('src/presentation/screen.ts', 'export const Screen = true;\n');
    write('lib/orphan.ts', 'export const orphan = true;\n');
    const ambiguous: AutopsiaConfig = {
      ...config,
      layers: [
        ...config.layers,
        { name: 'all-src', patterns: ['src/*'], allowedDependencies: [] },
      ],
    };
    const coverage = computeAnalysisCoverage(buildGraph(root, ambiguous), ambiguous);
    expect(coverage.complete).toBe(false);
    expect(coverage.ambiguousFiles).toBe(1);
    expect(coverage.unclassifiedFiles).toBe(1);
    expect(coverage.issues.some((issue) => issue.kind === 'ambiguous-layer')).toBe(true);
    expect(coverage.issues.some((issue) => issue.kind === 'unclassified-file')).toBe(true);
  });
});
