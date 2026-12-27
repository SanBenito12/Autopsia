import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanProject } from '../src/api';
import { ScanResult } from '../src/domain/types';
import { CLIENT_SCRIPT } from '../src/presentation/viewer/client';

function scan(root: string): ScanResult {
  const outcome = scanProject(root, { baseline: false });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.result;
}

const summary = ({ violations }: ScanResult) => violations.map((v) => `${v.file}:${v.line} ${v.rule} ${v.message}`);

describe('Autopsia pasa su propio análisis', () => {
  let tmpRoot: string;
  beforeEach(() => { tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-self-')); });
  afterEach(() => { fs.rmSync(tmpRoot, { recursive: true, force: true }); });

  it('no tiene violaciones, avisos ni excepciones, y clasifica todo su código', { timeout: 60000 }, () => {
    const result = scan(path.resolve(__dirname, '..'));
    expect(summary(result)).toEqual([]);
    expect(result.suppressedCount ?? 0).toBe(0);
    expect(result.analysis?.issues).toEqual([]);
    expect(result.configWarnings ?? []).toEqual([]);
    expect(result.readiness?.cleanArchVerdict).toBe('verified');
    expect(result.readiness?.cleanCodeVerdict).toBe('clean');
  });

  it('el script del visor, que viaja como texto, cumple las mismas reglas', { timeout: 60000 }, () => {
    fs.mkdirSync(path.join(tmpRoot, 'client'));
    fs.writeFileSync(path.join(tmpRoot, 'client', 'report.js'), CLIENT_SCRIPT);
    fs.writeFileSync(path.join(tmpRoot, 'autopsia.config.json'), JSON.stringify({
      layers: [{ name: 'client', patterns: ['client/*'], allowedDependencies: [] }],
      dataAccessModules: [],
      noDirectDataAccessIn: ['client'],
      platform: 'web',
    }));
    const result = scan(tmpRoot);
    expect(result.totalFiles).toBe(1);
    expect(summary(result)).toEqual([]);
  });
});
