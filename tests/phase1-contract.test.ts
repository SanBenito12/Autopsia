import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analysisCoveragePercent, compareReports, present, saveBaseline, scanProject } from '../src/api';
import { SAMPLE_APP } from './helpers';

// Exercise the production entry point, not a reimplementation of the rule pipeline.
describe('Contrato de análisis compartido por escritorio y CLI', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'autopsia-contract-'));
    cpSync(join(SAMPLE_APP, 'src'), join(root, 'src'), { recursive: true });
    cpSync(join(SAMPLE_APP, 'autopsia.config.json'), join(root, 'autopsia.config.json'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function scan() {
    const outcome = scanProject(root);
    if (!outcome.ok) throw Error(outcome.error.message);
    return outcome.result;
  }

  it('distingue cobertura, aristas de ejecución, tipos y hallazgos estables en ambos idiomas', () => {
    const result = scan();
    expect(result).toMatchObject({
      totalFiles: 8,
      filesByLayer: { presentation: 4, domain: 2, data: 1, infrastructure: 1 },
      analysis: {
        complete: true,
        classifiedFiles: 8,
        resolvedInternalDependencies: 9,
        unresolvedInternalDependencies: 0,
        issues: [],
      },
      healthByLayer: { presentation: 50, domain: 50, data: 100, infrastructure: 100 },
      readiness: { cleanArchVerdict: 'failing' },
    });
    expect(result.graph.flatMap((n) => n.internalImports)).toHaveLength(5);
    expect(result.graph.flatMap((n) => n.typeOnlyImports ?? [])).toHaveLength(4);
    for (const lang of ['en', 'es'] as const) {
      const keys = result.violations.map((v) => {
        const item = present(v, lang);
        expect(item.severity).toBe('error');
        expect(item.message.trim()).not.toBe('');
        return [item.rule, item.file.replaceAll('\\', '/'), item.line].join(':');
      });
      expect(keys.sort()).toEqual([
        'circular-deps:src/presentation/screens/helperA.ts:1',
        'dependency-direction:src/domain/usecases/GetEventsUseCase.ts:3',
        'dependency-direction:src/presentation/screens/HomeScreen.tsx:3',
        'direct-data-access:src/presentation/screens/HomeScreen.tsx:2',
        'forbidden-external:src/domain/usecases/GetEventsUseCase.ts:1',
      ]);
    }
  });

  it('conserva la salud con deuda tolerada y reconoce la resolución del ciclo', () => {
    const before = scan();
    saveBaseline(root, before.violations);
    const accepted = scan();
    expect(accepted.violations).toEqual([]);
    expect(accepted.tolerated).toHaveLength(5);
    expect(accepted.healthByLayer).toEqual(before.healthByLayer);
    writeFileSync(join(root, 'src/presentation/screens/helperB.ts'), 'export const b = () => 1;\n');
    const after = scan();
    expect(after.violations).toEqual([]);
    expect(after.tolerated).toHaveLength(4);
    expect(after.analysis?.resolvedInternalDependencies).toBe(8);
    expect(after.healthByLayer.presentation).toBe(75);
    const changes = compareReports(before, after);
    expect(changes.added).toEqual([]);
    expect(changes.resolved.map((v) => v.rule)).toEqual(['circular-deps']);
    expect(changes.persistent).toHaveLength(4);
    expect(changes.coverage).toEqual({ previous: 100, current: 100, delta: 0 });
  });

  it.each(['react-native', 'expo', 'react-dom'])('contrasta efectos con y sin limpieza en %s', (dependency) => {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { react: '19', [dependency]: '*' } }));
    for (const clean of [true, false]) {
      writeFileSync(
        join(root, 'src/presentation/screens', clean ? 'Clean.tsx' : 'Leak.tsx'),
        "import { useEffect } from 'react';\nexport function Events() {\n  useEffect(() => {\n" +
          '    const id = setInterval(load, 5000);\n' +
          (clean ? '    return () => clearInterval(id);\n' : '') +
          '  }, []);\n  return null;\n}\n',
      );
    }
    const timers = scan().violations.filter((v) => v.rule === 'memory-leak');
    expect(timers).toHaveLength(1);
    expect(timers[0].file).toMatch(/Leak\.tsx$/);
    expect(timers[0].line).toBe(4);
  });

  it('JS y TS: una capa asignada no garantiza que se puedan resolver todos los imports', () => {
    writeFileSync(join(root, 'src/presentation/screens/Widget.jsx'), "import { missing } from './missing';\n");
    const result = scan();
    expect(result.totalFiles).toBe(9);
    expect(analysisCoveragePercent(result)).toBe(100);
    expect(result.analysis).toMatchObject({ complete: false, unresolvedInternalDependencies: 1 });
  });
});
