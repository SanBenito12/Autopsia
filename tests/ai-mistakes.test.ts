import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scanProject } from '../src/api';

/**
 * 29 errores que las IA cometen a menudo, puestos a propósito en tres proyectos
 * pequeños. Si una regla deja de ver alguno, este test lo dice.
 */
const PROJECTS: Record<string, { dependencies: string[]; mistakes: [where: string, code: string][] }> = {
  mobile: {
    dependencies: ['react', 'react-native', '@react-navigation/native', '@react-navigation/native-stack', 'react-native-vision-camera'],
    mistakes: [
      ['android/app/build.gradle:1', 'debugSigning'],
      ['src/screens/HomeScreen.tsx:3', 'undeclaredPackage'],
      ['src/screens/HomeScreen.tsx:9', 'timerLeak'],
      ['src/screens/HomeScreen.tsx:9', 'silentCatch'],
      ['src/screens/HomeScreen.tsx:13', 'rawText'],
      ['src/screens/HomeScreen.tsx:18', 'unknownScreen'],
      ['src/screens/HomeScreen.tsx:23', 'emptyHandler'],
      ['src/screens/ScanScreen.tsx:2', 'missingPermission'],
      ['src/services/api.ts:2', 'missingEnv'],
      ['src/services/api.ts:2', 'devUrl'],
    ],
  },
  api: {
    dependencies: ['hono', 'pg'],
    mistakes: [
      ['src/db/client.ts:8', 'sqlInjection'],
      ['src/index.ts:6', 'openCors'],
      ['src/index.ts:10', 'guessableSecret'],
      ['src/routes/orders.ts:5', 'openApi'],
      ['src/routes/orders.ts:9', 'contractInput'],
      ['src/routes/users.ts:5', 'floatingPromise'],
      ['src/routes/users.ts:6', 'leakedPassword'],
      ['src/routes/users.ts:8', 'shadowedRoute'],
      ['src/routes/users.ts:10', 'promiseResponse'],
    ],
  },
  web: {
    dependencies: ['next', 'react', 'react-dom'],
    mistakes: [
      ['src/components/Search.tsx:6', 'asyncEffectRace'],
      ['src/components/Search.tsx:7', 'stuckLoading'],
      ['src/components/Search.tsx:8', 'floatingPromise'],
      ['src/components/Search.tsx:10', 'endlessEffect'],
      ['src/components/Search.tsx:14', 'unsafeHtml'],
      ['src/components/Search.tsx:14', 'missingKey'],
      ['src/components/Search.tsx:15', 'inertControl'],
      ['src/lib/session.ts:2', 'uncheckedResponse'],
      ['src/lib/session.ts:4', 'webTokenStorage'],
      ['src/lib/session.ts:6', 'publicSecretEnv'],
    ],
  },
};

describe('errores típicos de una IA', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-ai-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it.each(Object.entries(PROJECTS))('%s: los encuentra todos en su línea', (name, { dependencies, mistakes }) => {
    fs.cpSync(path.resolve(__dirname, '../fixtures/ai-mistakes', name), root, { recursive: true });
    // Se escribe aquí para que GitHub no revise estos paquetes como si el repositorio los usara.
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: Object.fromEntries(dependencies.map((item) => [item, '*'])) }));
    const outcome = scanProject(root, { detect: true });
    const found = outcome.ok ? outcome.result.violations.map((v) => `${v.file.replace(/\\/g, '/')}:${v.line} ${v.diagnostic?.message.code.replace('rule.', '')}`) : [];
    expect(mistakes.map(([where, code]) => `${where} ${code}`).filter((mistake) => !found.includes(mistake))).toEqual([]);
  });
});
