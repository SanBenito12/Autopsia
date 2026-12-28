import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyProject, VerifyReport } from '../src/api';

let root: string;
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const scripts = (value: Record<string, string>) => write('package.json', JSON.stringify({ name: 'app', scripts: value }));
const statuses = (report: VerifyReport) => Object.fromEntries(report.steps.map((s) => [s.id, s.status]));
const OK = 'node -e "process.exit(0)"';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-verify-'));
  write('src/domain/a.ts', 'export const a = 1;\n');
  write('src/domain/a.test.ts', "it('vale uno', () => { expect(a).toBe(1); });\n");
  write('autopsia.config.json', JSON.stringify({
    layers: [{ name: 'domain', patterns: ['src/domain/*'], allowedDependencies: [] }], dataAccessModules: [], noDirectDataAccessIn: [],
  }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('autopsia verify', () => {
  it('solo aprueba cuando todas las comprobaciones pasan', async () => {
    scripts({ typecheck: OK, lint: OK, test: OK });
    const report = await verifyProject(root);
    expect(statuses(report)).toEqual({ scan: 'passed', types: 'passed', lint: 'passed', tests: 'passed' });
    expect(report.verdict).toBe('passed');
  });

  it('unos tests en verde no valen si no hay ningún test, esté donde esté', async () => {
    scripts({ typecheck: OK, lint: OK, test: OK });
    fs.rmSync(path.join(root, 'src/domain/a.test.ts'));
    const report = await verifyProject(root);
    expect(statuses(report).tests).toBe('missing');
    expect(report.verdict).toBe('incomplete');
    for (const file of ['__tests__/a.ts', 'test/app.e2e-spec.ts']) {
      write(file, "it('vale uno', () => { expect(a).toBe(1); });\n");
      expect(statuses(await verifyProject(root)).tests).toBe('passed');
      fs.rmSync(path.join(root, file));
    }
  }, 30_000);

  it('falla y muestra la salida cuando un script falla', async () => {
    scripts({ typecheck: OK, lint: OK, test: 'node -e "console.log(\'1 test roto\');process.exit(1)"' });
    const report = await verifyProject(root);
    expect(report.verdict).toBe('failed');
    expect(report.steps.find((s) => s.id === 'tests')?.output).toContain('1 test roto');
  });

  it('sin dependencias instaladas no dice que el código falle, sino qué falta', async () => {
    scripts({ typecheck: OK, lint: 'herramienta-que-no-esta .', test: OK });
    const report = await verifyProject(root);
    expect(statuses(report)).toMatchObject({ lint: 'missing', tests: 'passed' });
    expect(report.steps.find((s) => s.id === 'lint')?.detail).toContain('npm run lint');
  });

  it('si lo único que falta es una variable de entorno, la nombra en vez de culpar al código', async () => {
    const tests = async (...output: string[]) => {
      scripts({ test: 'node test.js' });
      write('test.js', `console.log(${JSON.stringify(output.join('\n'))}); process.exit(1);`);
      const { status, detail } = (await verifyProject(root)).steps.find((s) => s.id === 'tests')!;
      return [status, detail];
    };
    const absent = 'Error: TEST_DATABASE_URL es obligatoria (sin fallback a DATABASE_URL).';
    expect(await tests(absent, ' Test Files  2 failed | 4 passed (6)', '      Tests  28 passed (28)')).toEqual(['missing', 'this computer lacks the variable TEST_DATABASE_URL']);
    expect(await tests('Error: Missing API_TOKEN', 'Error: REDIS_URL is not defined')).toEqual(['missing', 'this computer lacks the variables API_TOKEN, REDIS_URL']);
    // Con cualquier otro fallo de por medio, el proyecto falla.
    expect((await tests(absent, 'AssertionError: expected 1 to be 2'))[0]).toBe('failed');
    expect((await tests(absent, '      Tests  1 failed | 27 passed (28)'))[0]).toBe('failed');
    expect((await tests(absent, 'TypeError: rows.map is not a function'))[0]).toBe('failed');
    expect((await tests('Error: INVALID_STATE received'))[0]).toBe('failed');
  });

  it('si el linter solo se queja de los archivos de Autopsia, lo dice', async () => {
    const lint = async (...files: string[]) => {
      const output = files.map((file) => `${file} format ━━━\n\n  × File content differs\n   31 │ + "files": ["src/env.ts"]\n`).join('\n');
      scripts({ lint: 'node lint.js', test: OK });
      write('lint.js', `console.log(${JSON.stringify(output)}); process.exit(1);`);
      const { status, detail } = (await verifyProject(root)).steps.find((s) => s.id === 'lint')!;
      return [status, detail.includes('Autopsia')];
    };
    expect(await lint('autopsia.config.json', './autopsia-report.json')).toEqual(['failed', true]);
    expect(await lint('autopsia.config.json', 'src/domain/a.ts:3:1')).toEqual(['failed', false]);
    expect(await lint()).toEqual(['failed', false]);
  });

  it('enseña la salida sin colores y dice el archivo aunque quede lejos del final', async () => {
    write('lint.js', "console.log('\\u001b[31msrc/a.ts format\\u001b[0m'); for (let i = 0; i < 40; i++) console.log('detalle ' + i + '\\n'); process.exit(1);");
    scripts({ typecheck: OK, lint: 'node lint.js', test: OK });
    const lines = (await verifyProject(root)).steps.find((s) => s.id === 'lint')?.output?.split('\n') ?? [];
    expect(lines[0]).toBe('src/a.ts format');
    expect(lines.join('')).not.toContain('\u001b');
    expect(lines).toHaveLength(22);
  });

  it('comprobar no instala paquetes por su cuenta', async () => {
    scripts({ typecheck: OK, lint: OK, test: 'node -e "process.exit(process.env.pnpm_config_verify_deps_before_run === \'false\' ? 0 : 1)"' });
    expect(statuses(await verifyProject(root)).tests).toBe('passed');
  });

  it('la falta de evidencia no cuenta como aprobado y nunca ejecuta scripts que modifican archivos', async () => {
    scripts({ lint: 'node -e "require(\'fs\').writeFileSync(\'tocado\',\'\')" --fix', test: 'echo "Error: no test specified" && exit 1' });
    write('tsconfig.json', '{}');
    const report = await verifyProject(root);
    expect(statuses(report)).toEqual({ scan: 'passed', types: 'missing', lint: 'missing', tests: 'missing' });
    expect(report.verdict).toBe('incomplete');
    expect(fs.existsSync(path.join(root, 'tocado'))).toBe(false);
  });

  it('comprueba cada proyecto cuando el tsconfig raíz solo tiene references', async () => {
    fs.symlinkSync(path.join(__dirname, '../node_modules'), path.join(root, 'node_modules'), 'junction');
    write('tsconfig.json', '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }');
    write('tsconfig.app.json', '{ "compilerOptions": { "strict": true, "types": [] }, "include": ["src"], "exclude": ["**/*.test.ts"] }');
    for (const typecheck of [undefined, 'tsc --noEmit']) {
      scripts({ lint: OK, test: OK, ...(typecheck && { typecheck }) });
      write('src/domain/a.ts', 'export const a: number = 1;\n');
      expect(statuses(await verifyProject(root)).types).toBe('passed');
      write('src/domain/a.ts', 'export const a: number = "texto";\n');
      expect(statuses(await verifyProject(root)).types).toBe('failed');
    }
  }, 60_000);

  it('detiene lo que supera el tiempo límite', async () => {
    scripts({ lint: OK, test: 'node -e "setInterval(() => {}, 1000)"' });
    const report = await verifyProject(root, { timeoutSeconds: 3 });
    expect(statuses(report)).toMatchObject({ types: 'not-applicable', tests: 'failed' });
  });
});

describe('compuertas de scan en la CLI', () => {
  const cli = (...args: string[]) => spawnSync(process.execPath,
    [require.resolve('tsx/cli'), path.join(__dirname, '../src/index.ts'), 'scan', root, ...args], { encoding: 'utf-8' });

  it('--max-warnings falla solo por encima del máximo y --format json emite JSON puro', { timeout: 60000 }, () => {
    write('src/domain/a.ts', 'export const a = (x: any) => x;\n');
    const strict = cli('--ci', '--max-warnings', '0', '--format', 'json');
    expect(strict.status).toBe(1);
    expect(JSON.parse(strict.stdout).violations).toHaveLength(1);
    expect(cli('--ci', '--max-warnings', '1').status).toBe(0);
    expect(cli('--max-warnings', 'cero').status).toBe(2);
    expect(cli('--format', 'xml').status).toBe(2);
  });
});
