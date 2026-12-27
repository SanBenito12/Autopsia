import { describe, expect, it } from 'vitest';
import { SAMPLE_APP } from './helpers';
import { runCli } from './setup/cli';

const runScan = (args: string[] = []) => runCli(['scan', ...args], { cwd: SAMPLE_APP });

describe('autopsia scan sin argumento', () => {
  it('usa el directorio actual y produce el mismo reporte que "scan ."', { timeout: 60_000 }, () => {
    const sinArg = runScan();
    const conPunto = runScan(['.']);

    expect(sinArg.status).toBe(0);
    expect(sinArg.stdout).toContain('8 files analyzed');
    expect(sinArg.stdout).toContain('Total: 5 violations');

    // mismo cwd, mismo default: el reporte debe ser idéntico
    expect(sinArg.stdout).toBe(conPunto.stdout);
  });
});
