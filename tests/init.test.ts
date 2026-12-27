import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openFolder } from '../src/infrastructure/project-folder';
import { initProject, measureConfigCoverage, scanProject } from '../src/api';
import { formatJson } from '../src/application/json-format';
import { detectLayers } from '../src/application/init/layer-detection';
import { buildConfig } from '../src/application/init/layered-config';
import { AutopsiaConfig } from '../src/domain/types';

let tmpRoot: string;

function mkdirs(...dirs: string[]): void {
  for (const dir of dirs) fs.mkdirSync(path.join(tmpRoot, dir), { recursive: true });
}

function readConfig(): AutopsiaConfig {
  return JSON.parse(fs.readFileSync(path.join(tmpRoot, 'autopsia.config.json'), 'utf-8'));
}

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-init-'));
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('detectLayers', () => {
  it('detecta capas por feature sin solapar carpetas dentro de domain', () => {
    mkdirs('src/features/auth/domain/services', 'src/features/auth/presentation', 'src/features/cart/data', 'src/domain');
    expect(detectLayers(openFolder(tmpRoot))).toEqual([
      { name: 'presentation', folders: ['features/auth/presentation'] },
      { name: 'domain', folders: ['domain', 'features/auth/domain'] },
      { name: 'data', folders: ['features/cart/data'] },
    ]);
  });
  it('detecta las cuatro capas con nombres canónicos', () => {
    mkdirs('src/presentation', 'src/domain', 'src/data', 'src/infrastructure');
    const detected = detectLayers(openFolder(tmpRoot));
    expect(detected.map((d) => d.name)).toEqual(['presentation', 'domain', 'data', 'infrastructure']);
  });

  it('detecta nombres alternativos (screens, core, repositories, services)', () => {
    mkdirs('src/screens', 'src/core', 'src/repositories', 'src/services');
    const detected = detectLayers(openFolder(tmpRoot));
    expect(detected).toEqual([
      { name: 'presentation', folders: ['screens'] },
      { name: 'domain', folders: ['core'] },
      { name: 'data', folders: ['repositories'] },
      { name: 'infrastructure', folders: ['services'] },
    ]);
  });

  it('agrupa varias carpetas de la misma capa', () => {
    mkdirs('src/screens', 'src/ui', 'src/domain');
    const detected = detectLayers(openFolder(tmpRoot));
    const presentation = detected.find((d) => d.name === 'presentation');
    expect(presentation?.folders.sort()).toEqual(['screens', 'ui']);
  });

  it('sin src/ no detecta nada', () => {
    expect(detectLayers(openFolder(tmpRoot))).toEqual([]);
  });

  it('ignora carpetas que no corresponden a ninguna capa', () => {
    mkdirs('src/utils', 'src/assets');
    expect(detectLayers(openFolder(tmpRoot))).toEqual([]);
  });
});

describe('buildConfig', () => {
  it('genera reglas por defecto: dependencias hacia adentro (todas → domain)', () => {
    mkdirs('src/presentation', 'src/domain', 'src/data', 'src/infrastructure');
    const config = buildConfig(detectLayers(openFolder(tmpRoot)));

    const byName = Object.fromEntries(config.layers.map((l) => [l.name, l]));
    expect(byName['presentation'].allowedDependencies).toEqual(['domain']);
    expect(byName['domain'].allowedDependencies).toEqual([]);
    expect(byName['domain'].forbiddenExternal).toEqual(['react', 'react-native', 'axios', '@supabase']);
    expect(byName['data'].allowedDependencies).toEqual(['domain', 'infrastructure']);
    // infrastructure implementa contratos del domain (RepositoryImpl importa
    // interfaces y errores) — prohibirlo generaba falsos positivos masivos
    expect(byName['infrastructure'].allowedDependencies).toEqual(['domain']);
    expect(config.noDirectDataAccessIn).toEqual(['presentation']);
    expect(config.dataAccessModules).toContain('axios');
    expect(config.strict).toBe(true);
  });

  it('solo permite depender de capas realmente detectadas', () => {
    mkdirs('src/screens', 'src/data');
    const config = buildConfig(detectLayers(openFolder(tmpRoot)));

    const byName = Object.fromEntries(config.layers.map((l) => [l.name, l]));
    // no hay domain ni infrastructure: la UI usa la capa más cercana que existe
    expect(byName['presentation'].allowedDependencies).toEqual(['data']);
    expect(byName['data'].allowedDependencies).toEqual([]);
  });

  it('los patterns apuntan a las carpetas reales', () => {
    mkdirs('src/views', 'src/core');
    const config = buildConfig(detectLayers(openFolder(tmpRoot)));

    const byName = Object.fromEntries(config.layers.map((l) => [l.name, l]));
    expect(byName['presentation'].patterns).toEqual(['src/views/*']);
    expect(byName['domain'].patterns).toEqual(['src/core/*']);
  });

  it('mide cuando el config generado cubre muy poco de un proyecto feature-first', () => {
    mkdirs('src/infrastructure', 'src/features/auth');
    fs.writeFileSync(path.join(tmpRoot, 'src/infrastructure/client.ts'), 'export {};\n');
    fs.writeFileSync(path.join(tmpRoot, 'src/features/auth/Login.tsx'), 'export {};\n');
    const config = buildConfig(detectLayers(openFolder(tmpRoot)));

    expect(measureConfigCoverage(tmpRoot, config)).toEqual({
      totalFiles: 2,
      classifiedFiles: 1,
      percent: 50,
      unclassifiedExamples: [path.join('src', 'features', 'auth', 'Login.tsx')],
    });
  });
});

describe('initProject', () => {
  it('crea autopsia.config.json con las capas detectadas', () => {
    mkdirs('src/presentation', 'src/domain');
    const result = initProject(tmpRoot);

    expect(result.status).toBe('created');
    expect(fs.existsSync(result.configPath)).toBe(true);
    expect(readConfig().layers.map((l) => l.name)).toEqual(['presentation', 'domain']);
  });

  it('sin capas detectadas guarda una configuración que no exige arquitectura', () => {
    mkdirs('src/utils');
    fs.writeFileSync(path.join(tmpRoot, 'src/utils/a.ts'), 'export const a = 1;\n');
    const result = initProject(tmpRoot);

    expect(result.status).toBe('created-without-layers');
    expect(readConfig().layers).toEqual([]);
    const scan = scanProject(tmpRoot);
    expect(scan.ok && scan.result.analysis?.complete).toBe(true);
    expect(scan.ok && scan.result.readiness?.cleanArchVerdict).toBe('unverified');
  });

  it('nunca sobrescribe un config existente sin force', () => {
    mkdirs('src/domain');
    fs.writeFileSync(path.join(tmpRoot, 'autopsia.config.json'), '{"custom": true}', 'utf-8');

    const result = initProject(tmpRoot);
    expect(result.status).toBe('exists');
    expect(fs.readFileSync(path.join(tmpRoot, 'autopsia.config.json'), 'utf-8')).toBe('{"custom": true}');
  });

  it('con force sí sobrescribe', () => {
    mkdirs('src/domain');
    fs.writeFileSync(path.join(tmpRoot, 'autopsia.config.json'), '{"custom": true}', 'utf-8');

    const result = initProject(tmpRoot, true);
    expect(result.status).toBe('created');
    expect(readConfig().layers.map((l) => l.name)).toEqual(['domain']);
  });
});

const write = (file: string, text = 'export {};\n') => {
  fs.mkdirSync(path.dirname(path.join(tmpRoot, file)), { recursive: true });
  fs.writeFileSync(path.join(tmpRoot, file), text);
};
const manifest = (dependencies: Record<string, string>) => write('package.json', JSON.stringify({ dependencies }));
const layerNames = () => readConfig().layers.map((layer) => layer.name);

describe('proyectos web', () => {
  it('una app de Vite por carpetas queda cubierta sin configurar nada', () => {
    manifest({ react: '19', 'react-dom': '19' });
    for (const file of ['pages/Home.tsx', 'components/Card.tsx', 'hooks/useUser.ts', 'services/api.ts', 'App.tsx', 'main.tsx']) write(`src/${file}`);
    write('vite.config.ts');
    write('src/assets/logo.svg', '<svg/>');
    initProject(tmpRoot);
    const config = readConfig();
    expect(layerNames()).toEqual(['pages', 'components', 'hooks', 'services', 'composition']);
    expect(config.noDirectDataAccessIn).toEqual(['pages', 'components']);
    expect(config.layers.find((l) => l.name === 'components')?.allowedDependencies).toEqual(['hooks']);
    expect(measureConfigCoverage(tmpRoot, config).percent).toBe(100);
  });

  it('respeta las capas reales y añade pages y las entradas', () => {
    manifest({ react: '19', 'react-dom': '19' });
    for (const file of ['domain/user.ts', 'data/repo.ts', 'pages/Home.tsx', 'components/Card.tsx', 'main.tsx']) write(`src/${file}`);
    initProject(tmpRoot);
    const config = readConfig();
    expect(config.layers.find((l) => l.name === 'presentation')?.allowedDependencies).toEqual(['domain']);
    expect(config.layers.find((l) => l.name === 'domain')?.forbiddenExternal).toContain('react');
    expect(measureConfigCoverage(tmpRoot, config).percent).toBe(100);
  });

  it('un servidor junto a la web también es donde se conecta todo', () => {
    manifest({ hono: '4', react: '19', 'react-dom': '19', vite: '7' });
    for (const file of ['domain/user.ts', 'infrastructure/repo.ts', 'presentation/App.tsx', 'main.tsx', 'server.ts']) write(`src/${file}`);
    initProject(tmpRoot);
    expect(readConfig().layers.find((l) => l.name === 'composition')?.files).toEqual(['src/main.tsx', 'src/server.ts']);
  });

  it('reconoce Next sin src/ y no toca los proyectos React Native', () => {
    manifest({ next: '16', react: '19', 'react-dom': '19' });
    for (const file of ['app/page.tsx', 'components/Card.tsx', 'lib/format.ts', 'middleware.ts', 'next.config.ts']) write(file);
    initProject(tmpRoot);
    expect(layerNames()).toEqual(['components', 'shared', 'composition']);
    expect(measureConfigCoverage(tmpRoot, readConfig()).percent).toBe(100);

    manifest({ 'react-native': '0.80', 'react-dom': '19', 'expo-router': '6' });
    initProject(tmpRoot, true);
    expect(layerNames()).toContain('routes');
  });
});

describe('apps React Native reales', () => {
  it('app/ sin Expo Router es la carpeta del código, no las rutas', () => {
    manifest({ 'react-native': '0.80', react: '19' });
    for (const file of ['app/views/Home.tsx', 'app/containers/List.tsx', 'app/domain/user.ts', 'app/services/api.ts']) write(file);
    initProject(tmpRoot);
    expect(readConfig().layers.find(({ name }) => name === 'presentation')?.patterns).toEqual(['app/views/*', 'app/containers/*']);
    expect(layerNames()).not.toContain('routes');
    expect(measureConfigCoverage(tmpRoot, readConfig()).percent).toBe(100);
  });

  it('sin dominio, las pantallas pueden usar los servicios; con dominio, no', () => {
    manifest({ 'react-native': '0.80', react: '19' });
    for (const file of ['src/screens/Home.tsx', 'src/services/api.ts']) write(file);
    initProject(tmpRoot);
    const allowed = () => readConfig().layers.find(({ name }) => name === 'presentation')?.allowedDependencies;
    expect(allowed()).toEqual(['infrastructure']);

    write('src/domain/user.ts');
    initProject(tmpRoot, true);
    expect(allowed()).toEqual(['domain']);
  });

  it('solo exige index.ts si las features del proyecto ya lo usan', () => {
    manifest({ 'react-native': '0.80', react: '19' });
    for (const file of ['src/screens/Home.tsx', 'src/features/cart/cart.ts', 'src/features/login/login.ts']) write(file);
    initProject(tmpRoot);
    expect(readConfig().features).toEqual({ patterns: ['src/features/*'], enforcePublicApi: false });

    write('src/features/cart/index.ts');
    initProject(tmpRoot, true);
    expect(readConfig().features?.enforcePublicApi).toBe(true);
  });
});

describe('reviewable React Native proposal', () => {
  it('previews composition, application and recognized shared layers without writing', async () => {
    const { buildReactNativeConfig } = await import('../src/application/init/react-native-config');
    mkdirs(
      'src/app', 'src/di', 'src/application', 'src/domain', 'src/presentation',
      'src/shared/domain', 'src/shared/components', 'src/shared/theme', 'src/shared/hooks', 'src/shared/utils',
      'src/features/cart/application', 'src/features/cart/shared/data'
    );
    fs.writeFileSync(path.join(tmpRoot, 'src/shared/hooks/.gitkeep'), '');
    fs.writeFileSync(path.join(tmpRoot, 'App.tsx'), 'export {};');
    const proposal = buildReactNativeConfig(openFolder(tmpRoot));
    const byName = Object.fromEntries(proposal.layers.map(l => [l.name, l]));
    expect(byName.composition.files).toEqual(['App.tsx']);
    expect(byName.composition.allowedDependencies).toContain('presentation');
    expect(byName.presentation.allowedDependencies).toEqual(['application', 'domain', 'shared']);
    expect(byName.presentation.patterns).toContain('src/shared/components/*');
    expect(byName.presentation.patterns).toContain('src/shared/theme/*');
    expect(byName.presentation.patterns).not.toContain('src/shared/hooks/*');
    expect(byName.application.allowedDependencies).toEqual(['domain', 'shared']);
    expect(byName.domain.allowedDependencies).toEqual(['shared']);
    expect(byName.domain.patterns).toContain('src/shared/domain/*');
    expect(byName.shared).toMatchObject({ patterns: ['src/shared/utils/*'], allowedDependencies: ['domain', 'data'] });
    const result = initProject(tmpRoot, false, { preset: 'react-native', dryRun: true });
    expect(result.status).toBe('preview'); expect(result.config).toEqual(proposal);
    expect(fs.existsSync(result.configPath)).toBe(false);
    fs.writeFileSync(result.configPath, '{"keep": true}');
    initProject(tmpRoot, true, { preset: 'react-native', dryRun: true });
    expect(fs.readFileSync(result.configPath, 'utf8')).toBe('{"keep": true}');
    expect(initProject(tmpRoot, false, { preset: 'react-native' }).status).toBe('exists');
  });
});

describe('app de React Native sin dominio', () => {
  it('separa lo que comparten todas las capas y reconoce las pantallas sueltas de cada feature', () => {
    const files = ['src/features/auth/LoginScreen.tsx', 'src/features/auth/hooks/useLogin.ts', 'src/shared/api/client.ts', 'src/shared/utils/date.ts', 'src/types/user.ts', 'src/store/session.ts', 'App.tsx'];
    for (const file of files) {
      mkdirs(path.dirname(file));
      fs.writeFileSync(path.join(tmpRoot, file), 'export const a = 1;\n');
    }
    const { config } = initProject(tmpRoot, false, { preset: 'react-native', dryRun: true });
    const byName = Object.fromEntries((config?.layers ?? []).map((layer) => [layer.name, layer]));
    expect(Object.keys(byName).sort()).toEqual(['composition', 'infrastructure', 'presentation', 'shared']);
    expect(byName.presentation.allowedDependencies).toEqual(['infrastructure', 'shared']);
    expect(byName.shared.allowedDependencies).toEqual(['infrastructure']);
    expect(config && measureConfigCoverage(tmpRoot, config).percent).toBe(100);
  });
});

describe('capas que solo se detectaron', () => {
  it('sugieren la dirección, pero no frenan hasta que alguien guarda la configuración', () => {
    for (const [file, text] of Object.entries({
      'src/domain/a.ts': "import { b } from '../presentation/b';\nexport const a = b;\n", 'src/presentation/b.ts': 'export const b = 1;\n',
    })) {
      mkdirs(path.dirname(file));
      fs.writeFileSync(path.join(tmpRoot, file), text);
    }
    const direction = () => {
      const scan = scanProject(tmpRoot, { detect: true });
      return scan.ok ? scan.result.violations.find((v) => v.rule === 'dependency-direction') : undefined;
    };
    expect(direction()).toMatchObject({ severity: 'warning', confidence: 'suggestion' });
    initProject(tmpRoot);
    expect(direction()).toMatchObject({ severity: 'error', confidence: 'confirmed' });
  });
});

describe('formato de lo que guarda', () => {
  const LIST = Array.from({ length: 6 }, (_, index) => `carpeta${index}/*`);
  const save = (files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(tmpRoot, file), text);
    return formatJson(openFolder(tmpRoot), { layers: [{ files: ['a'], patterns: LIST }], vacio: [] });
  };

  it('sigue la sangría y el ancho del proyecto, para no romper su lint', () => {
    const wide = `"patterns": ["${LIST.join('", "')}"]`;
    expect(6 + wide.length).toBe(102);
    expect(save({ 'package.json': '{\n  "name": "a"\n}\n' })).toBe(
      `{\n  "layers": [\n    {\n      "files": ["a"],\n      "patterns": [\n${LIST.map((item) => `        "${item}"`).join(',\n')}\n      ]\n    }\n  ],\n  "vacio": []\n}\n`);
    expect(save({ 'biome.json': '{ "formatter": { "lineWidth": 102 } }' })).toContain(`\n      ${wide}\n`);
    expect(save({ 'biome.json': '{ "formatter": { "lineWidth": 101 } }' })).not.toContain(wide);
    expect(save({ 'package.json': '{\n\t"name": "a"\n}\n' })).toContain('\n\t"layers": [\n\t\t{\n\t\t\t"files": ["a"],');
  });
});
