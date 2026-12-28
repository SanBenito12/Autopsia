import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { quoted } from '../src/shared/i18n/command';

describe('las órdenes que se sugieren se pueden copiar y pegar', () => {
  it('lo sencillo va sin comillas', () => {
    expect(['src/a.ts:12', '../mi-app', 'C:\\Users\\RUNNER~1\\app'].map(quoted)).toEqual(['src/a.ts:12', '../mi-app', 'C:\\Users\\RUNNER~1\\app']);
  });

  it.skipIf(process.platform === 'win32').each([
    'app/(tabs)/index.tsx:4', 'app/[id]/page.tsx', 'app/$user.tsx:1', '/home/yo/Mis proyectos/tienda', 'src/a&b.ts', '~raro.ts', 'src/niño.ts',
  ])('la terminal recibe entero %s', (argument) => {
    expect(execFileSync('sh', ['-c', `printf %s ${quoted(argument)}`], { encoding: 'utf8' })).toBe(argument);
  });
});
