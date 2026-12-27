import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemLanguage } from '../src/cli/language';
import { closestCommand } from '../src/cli/suggestions';
import { SAMPLE_APP } from './helpers';

const CLI = path.resolve(__dirname, '../src/index.ts');
const run = (args: string[], cwd = SAMPLE_APP) => spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], {
  cwd, encoding: 'utf-8', env: { ...process.env, FORCE_COLOR: '0', GITHUB_ACTIONS: '' },
});

/** El reporte cambia de fecha en cada ejecución. */
const withoutDate = (text: string) => text.replace(/"scannedAt": "[^"]+"/, '');

describe('comandos cortos', { timeout: 60_000 }, () => {
  let root: string;
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-short-'));
    fs.cpSync(SAMPLE_APP, root, { recursive: true });
  });
  afterAll(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('"autopsia" a secas revisa la carpeta igual que "autopsia scan"', () => {
    expect(withoutDate(run(['--format', 'json']).stdout)).toBe(withoutDate(run(['scan', '--format', 'json']).stdout));
  });

  it('sin configuración usa las capas detectadas y no escribe nada', () => {
    const config = path.join(root, 'autopsia.config.json');
    const saved = fs.readFileSync(config, 'utf-8');
    fs.rmSync(config);
    const short = run([root, '--lang', 'es']);
    const long = run(['scan', root]);
    expect(short.status).toBe(0);
    expect(short.stdout).toContain('Total: 5 violaciones');
    expect(short.stderr).toContain('se usaron las capas detectadas (presentation, domain, data, infrastructure)');
    expect(fs.existsSync(config)).toBe(false);
    expect(long.status).toBe(2);
    expect(long.stderr).toContain('npx github:SanBenito12/Autopsia');
    fs.writeFileSync(config, saved);
  });

  it('accept, ci y compare equivalen a las opciones largas de scan', () => {
    const before = path.join(root, 'before.json');
    expect(run(['ci', root, '-o', before]).status).toBe(1);
    expect(run(['accept', root]).stdout).toContain('5 violation(s) tolerated');
    expect(run(['ci', root]).status).toBe(0);
    expect(run(['compare', before, root]).stdout).toBe(run(['scan', root, '--compare', before]).stdout);
  });

  it('un comando o una opción mal escritos dicen cuál era el correcto', () => {
    const command = run(['scna']);
    expect(command.status).toBe(2);
    expect(command.stderr).toContain('Did you mean autopsia scan?');
    const option = run(['scan', '--watchh', '--lang', 'es']);
    expect(option.status).toBe(1);
    expect(option.stderr).toContain('¿Quisiste decir --watch?');
    expect(run(['compare']).stderr).toContain('Missing argument: before');
  });

  it('sarif deja en stdout solo el informe, con rutas desde la carpeta actual', () => {
    const { stdout } = run(['ci', 'sample-app', '--format', 'sarif'], path.dirname(SAMPLE_APP));
    const { version, runs: [{ results, tool }] } = JSON.parse(stdout);
    expect(version).toBe('2.1.0');
    expect(results).toHaveLength(5);
    expect(results[0].locations[0].physicalLocation).toEqual({
      artifactLocation: { uri: 'sample-app/src/domain/usecases/GetEventsUseCase.ts' }, region: { startLine: 3 },
    });
    expect(tool.driver.rules[results[0].ruleIndex].id).toBe(results[0].ruleId);
  });
});

describe('idioma y sugerencias', () => {
  it('usa el idioma del sistema solo en una terminal y fuera de CI', () => {
    const spanish = { isTerminal: true, env: { LANG: 'es_MX.UTF-8' }, system: 'en-US' };
    expect(systemLanguage(spanish)).toBe('es');
    expect(systemLanguage({ ...spanish, env: {}, system: 'es-ES' })).toBe('es');
    expect(systemLanguage({ ...spanish, isTerminal: false })).toBe('en');
    expect(systemLanguage({ ...spanish, env: { ...spanish.env, CI: 'true' } })).toBe('en');
    expect(systemLanguage({ ...spanish, env: { LANG: 'est_EE' } })).toBe('en');
  });

  it('no sugiere comandos que no se parecen', () => {
    const commands = ['view', 'watch', 'ci', 'scan', 'doctor'];
    expect(closestCommand('viwe', commands)).toBe('view');
    expect(closestCommand('docter', commands)).toBe('doctor');
    expect(closestCommand('src', commands)).toBeUndefined();
  });
});
