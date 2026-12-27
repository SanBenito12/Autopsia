import { describe, expect, it } from 'vitest';
import { SAMPLE_APP } from './helpers';
import { runCli } from './setup/cli';

const runScan = (args: string[] = []) => runCli(['scan', ...args], { cwd: SAMPLE_APP });

describe('autopsia scan sin argumento', () => {
  it('usa el directorio actual y produce el mismo reporte que "scan ."', { timeout: 60_000 }, () => {
    const sinArg = runScan();
    const conPunto = runScan(['.']);

    expect(sinArg.status).toBe(0);
    expect(sinArg.stdout).toContain('NOT READY');
    expect(sinArg.stdout).toContain('5 problems block this release.');

    // mismo cwd, mismo default: el reporte debe ser idéntico
    expect(sinArg.stdout).toBe(conPunto.stdout);
  });

  it('enseña tres cosas y deja el resto para --all; en CI sale todo', { timeout: 60_000 }, () => {
    const [short, full, ci] = [runScan(), runScan(['--all']), runScan(['--ci'])].map(({ stdout }) => stdout);
    expect(short).toContain('Fix first');
    expect(short).toContain('and 1 more');
    expect(short).not.toMatch(/dependency-direction|coverage|Clean Architecture/i);
    for (const text of [full, ci]) {
      expect(text).toContain('Block the release');
      expect(text).toContain('(5)');
      expect(text).toContain('dependency-direction');
      expect(text).toContain('Clean Architecture');
    }
  });
});
