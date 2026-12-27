import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanProject } from '../src/api';
import { applyBaseline, toEntry } from '../src/domain/baseline';
import { validateConfig } from '../src/domain/config-validation';
import { AutopsiaConfig, ScanResult, Violation } from '../src/domain/types';
import { printGitHubAnnotations } from '../src/presentation/github';

let root: string;
const config: AutopsiaConfig = {
  layers: [
    { name: 'presentation', patterns: ['src/presentation/*'], allowedDependencies: ['domain'] },
    { name: 'domain', patterns: ['src/domain/*'], allowedDependencies: [] },
    { name: 'data', patterns: ['src/data/*'], allowedDependencies: ['domain'] },
  ],
  dataAccessModules: ['axios'],
  noDirectDataAccessIn: ['presentation'],
  strict: true,
};

function write(file: string, text: string): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}
function scan(): ScanResult {
  const outcome = scanProject(root);
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.result;
}
const found = (result: ScanResult) => result.violations.map((v) => `${v.rule} ${v.file.replace(/\\/g, '/')}:${v.line}`);
const smells = (result: ScanResult) => (result.configWarnings ?? []).map((w) => w.diagnostic?.message.code);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-web-'));
  write('autopsia.config.json', JSON.stringify(config));
  write('package.json', JSON.stringify({ dependencies: { react: '19', 'react-dom': '19', axios: '1' } }));
  write('src/data/client.js', 'export const client = 1;\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('proyectos web y JavaScript', () => {
  it('analiza .jsx y .js, también con alias @/ sin declarar', () => {
    write('src/presentation/Home.jsx', "import axios from 'axios';\nimport { client } from '@/data/client';\nexport const Home = () => <p>{axios.get(client)}</p>;\n");
    write('babel.config.js', 'module.exports = {};\n');
    write('public/vendor.min.js', 'eval("x");\n');
    const result = scan();
    expect(result.graph.map((n) => n.path.replace(/\\/g, '/'))).toEqual(['src/data/client.js', 'src/presentation/Home.jsx']);
    expect(result.analysis?.complete).toBe(true);
    expect(found(result)).toEqual([
      'dependency-direction src/presentation/Home.jsx:2',
      'direct-data-access src/presentation/Home.jsx:1',
    ]);
  });

  it('un alias que no se puede resolver cuenta como pendiente, no como paquete externo', () => {
    write('src/presentation/Home.jsx', "import { gone } from '@/data/gone';\nexport const Home = () => gone;\n");
    const { analysis } = scan();
    expect(analysis?.unresolvedInternalDependencies).toBe(1);
    expect(analysis?.complete).toBe(false);
  });

  it('avisa de lo que no puede evaluar sin romper la cobertura de un proyecto TypeScript', () => {
    write('src/domain/user.ts', 'export const user = 1;\n');
    write('src/presentation/Home.tsx', 'export const Home = () => null;\n');
    write('scripts/release.js', 'export const release = 1;\n');
    write('src/presentation/Card.vue', '<template />\n');
    const result = scan();
    expect(result.analysis?.complete).toBe(true);
    expect(smells(result)).toEqual(['smell.skippedJs', 'smell.unsupportedFiles']);
    expect(result.readiness?.cleanArchVerdict).toBe('partial');
  });

  it('usa el package.json más cercano en un monorepo', () => {
    const form = 'export function LoginModal() { return <><TextInput /><TextInput /></>; }\n';
    write('src/presentation/web/LoginModal.tsx', form);
    write('src/presentation/mobile/package.json', JSON.stringify({ dependencies: { 'react-native': '0.80' } }));
    write('src/presentation/mobile/LoginModal.tsx', form);
    expect(found(scan())).toEqual(['render-bottleneck src/presentation/mobile/LoginModal.tsx:1']);
  });
});

describe('domain-purity', () => {
  it('detecta globales del entorno, JSX y tipos de capas externas en el dominio', () => {
    write('src/data/row.ts', 'export interface Row { id: string }\n');
    write('src/domain/user.tsx', "import type { Row } from '../data/row';\nexport const load = (r: Row) => fetch('/u/' + r.id);\nexport const lang = () => navigator.language;\nexport const view = () => <b />;\n");
    expect(found(scan()).filter((f) => f.startsWith('domain-purity')).sort()).toEqual([1, 2, 3, 4].map((line) => `domain-purity src/domain/user.tsx:${line}`));
  });

  it('acepta nombres locales iguales a un global y excepciones documentadas', () => {
    write('src/domain/doc.ts', [
      'export interface Invoice { document: string }',
      'export const read = (document: string, invoice: Invoice) => document + invoice.document;',
      '// autopsia-ignore-next-line domain-purity -- migración en curso',
      'export const lang = () => navigator.language;',
    ].join('\n'));
    const result = scan();
    expect(found(result)).toEqual([]);
    expect(result.suppressedCount).toBe(1);
  });
});

describe('duplicados, baseline y salida', () => {
  const body = `{
  const parts = value.trim().split('-').map((part) => part.toLowerCase());
  const [year, month, day] = parts;
  if (!year || !month || !day) return null;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}`;

  it('reporta la copia de una función aunque cambie el formato, no la original', () => {
    write('src/domain/a.ts', `export function parseDate(value: string) ${body}\n`);
    write('src/domain/b.ts', `// copia\nexport function toDate(value: string) ${body.replace(/\n {2}/g, '\n\n      ')}\n`);
    const duplicates = scan().violations.filter((v) => v.diagnostic?.message.code === 'rule.duplicateFunction');
    expect(duplicates.map((v) => v.message)).toEqual(['toDate es una copia exacta de parseDate (src/domain/a.ts)']);
  });

  it('el baseline tolera la misma deuda aunque cambie la medida, pero no otra función', () => {
    const violation = (message: string): Violation => ({ rule: 'clean-code', severity: 'warning', file: 'a.ts', message });
    const baseline = { version: 1 as const, updatedAt: '', violations: [toEntry(violation('La función load2 tiene 90 líneas de código (límite 60)'))] };
    const split = applyBaseline([
      violation('La función load2 tiene 85 líneas de código (límite 60)'),
      violation('La función load3 tiene 90 líneas de código (límite 60)'),
    ], baseline);
    expect(split.tolerated.map((v) => v.message)).toEqual([expect.stringContaining('load2')]);
    expect(split.fresh.map((v) => v.message)).toEqual([expect.stringContaining('load3')]);
  });

  it('escapa las anotaciones de GitHub para que un mensaje no corte el comando', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printGitHubAnnotations([{ rule: 'x', severity: 'error', file: 'a,b.ts', line: 1, message: '100%\nlisto' }]);
    expect(log).toHaveBeenCalledWith('::error file=a%2Cb.ts,line=1,title=Autopsia: x::100%25%0Alisto');
    log.mockRestore();
  });

  it('valida platform y rechaza límites desconocidos', () => {
    const codes = (extra: object) => validateConfig({ ...config, ...extra } as AutopsiaConfig).map((i) => i.diagnostic?.message.code);
    expect(codes({ platform: 'web', limits: { cognitiveComplexity: 10 } })).toEqual([]);
    expect(codes({ platform: 'desktop' })).toEqual(['config.platform']);
    expect(codes({ limits: { complejidad: 10 } })).toEqual(['config.limits']);
  });
});
