const parseJson = require('../parse-json.cjs');
// Capture the actual desktop renderer with the bundled utility engine, without
// launching Finder or accessing user preferences. Run after building both targets.
const { chromium } = require('../../desktop/node_modules/playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const base = path.resolve(__dirname, '../..');
const fixture = path.join(base, 'fixtures/sample-app');
const renderer = path.join(base, 'desktop/out/renderer');
const output = path.resolve(process.argv[2] || 'docs/fase1/pr3');
const app = 'http://desktop.test/';
const virtualRoot = '/proyectos/sample-app';

function engineData() {
  const port = new EventEmitter();
  process.parentPort = port;
  require('../../desktop/out/main/engine.js');
  function call(op) {
    let response;
    port.postMessage = (message) => {
      response = message;
    };
    port.emit('message', { data: { id: 1, op, args: [fixture, 'es'] } });
    assert.ok(response.ok, response.message);
    return response;
  }
  const scan = call('scan');
  assert.ok(scan.value.ok);
  const doctor = call('doctor');
  const json = execFileSync(
    process.execPath,
    [path.join(base, 'dist/index.js'), 'scan', fixture, '--format', 'json', '--lang', 'es'],
    { encoding: 'utf8' },
  );
  const cli = parseJson(json, 'CLI');
  const select = (report) => ({
    files: report.filesByLayer,
    health: report.healthByLayer,
    graph: report.graph,
    complete: report.analysis.complete,
    violations: report.violations.map((v) => [v.rule, v.file, v.line, v.severity]),
  });
  assert.deepEqual(select(JSON.parse(JSON.stringify(scan.value.result))), select(cli));
  const snippets = {};
  for (const { file } of cli.violations) {
    const lines = fs.readFileSync(path.join(fixture, file), 'utf8').trimEnd().split('\n');
    snippets[file] = lines.map((text, i) => ({ num: i + 1, text }));
  }
  const api = require('../../dist/api.js');
  api.setLocale('es');
  const replaceRoot = (value) => value.replaceAll(fixture, virtualRoot);
  const html = replaceRoot(api.generateHtml(cli));
  const payload = JSON.parse(
    JSON.stringify({ scan, doctor, snippets }, (_, v) => (typeof v === 'string' ? replaceRoot(v) : v)),
  );
  return { html, payload };
}

async function installBridge(page, html, payload) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(app).origin) return route.abort();
    if (url.pathname === '/report.html') return route.fulfill({ contentType: 'text/html', body: html });
    if (!/^\/(index\.html|assets\/[\w.-]+)$/.test(url.pathname)) return route.abort();
    return route.fulfill({ path: path.join(renderer, url.pathname) });
  });
  await page.addInitScript(
    ({ root, scan, doctor, snippets }) => {
      localStorage.setItem('tour-seen-v1', '1');
      const subscribe = () => () => {};
      const recent = {
        root,
        name: 'sample-app',
        lastOpenedAt: '',
        status: 'issues',
        newCount: scan.value.result.violations.length,
      };
      window.autopsia = {
        platform: 'linux',
        onOpenPath: subscribe,
        onWatchChange: subscribe,
        onMenu: subscribe,
        takePendingOpen: async () => null,
        recents: async () => [],
        watch: async () => {},
        pickFolder: async () => root,
        rememberStatus: async () => [recent],
        scan: () =>
          new Promise((resolve) => {
            window.finishScan = (state) => {
              delete window.finishScan;
              if (state === 'error') return resolve({ ok: false, message: 'Test failure' });
              if (state === 'missing')
                return resolve({ ok: true, value: { ok: false, error: { code: 'missing-config' } } });
              const response = structuredClone(scan);
              if (state) {
                const { result } = response.value;
                result.violations = [];
                result.analysis.complete = state !== 'incomplete';
                delete result.readiness;
              }
              resolve(response);
            };
          }),
        doctor: async () => doctor,
        initPreview: async () => {
          if (!window.previewFailed) {
            window.previewFailed = true;
            return { ok: false, message: 'Preview failed' };
          }
          return { ok: true, value: { json: '{}', coverage: { totalFiles: 8, classifiedFiles: 8, percent: 100 } } };
        },
        readSnippet: async (_, file, line) => ({
          lines: snippets[file].map((l) => ({ ...l, active: l.num === line })),
        }),
      };
    },
    { root: virtualRoot, ...payload },
  );
}
async function checkNavigation(page, shot) {
  const tab = page.locator('[data-tour=tab-findings]');
  const search = page.locator('.toolbar input');
  await tab.press('Enter');
  await page.locator('.summary-toggle').press('Enter');
  await page.locator('.summary').waitFor({ state: 'hidden' });
  await page.locator('.diagnostic-step button').first().press('Enter');
  await page.locator('.diagnostic-step button').last().press('Enter');
  await page.locator('.detail h2').filter({ hasText: 'helperA.ts' }).waitFor();
  await shot('09-detail', '.detail .live-snippet');
  await page.locator('.summary-toggle').press('Enter');
  assert.deepEqual(await page.locator('.layer-score').allTextContents(), ['50%', '50%', '100%', '100%']);
  await page.locator('.layer-bars button').filter({ hasText: 'presentation' }).press('Enter');
  await search.fill('circular-deps');
  await page.locator('.finding').first().waitFor();
  assert.equal(await page.locator('.finding').count(), 1);
  await tab.press('ArrowRight');
  await page.locator('.graph-controls input').fill('helperA');
  await page.locator('.graph-controls input').press('Enter');
  await page.locator('.node-card').waitFor();
  await page.locator('[data-tour=tab-graph]').press('ArrowLeft');
  assert.equal(await search.inputValue(), 'circular-deps');
  await page.locator('.case-actions .primary').press('Enter');
  await page.waitForFunction(() => !!window.finishScan);
  await page.evaluate(() => window.finishScan());
  await page.locator('.case-actions .primary:enabled').waitFor();
  assert.equal(await search.inputValue(), 'circular-deps');
  await page.locator('.detail .live-snippet').waitFor();
  await tab.press('ArrowRight');
  await page.locator('.node-card').waitFor();
  await page.locator('[data-tour=tab-graph]').press('ArrowLeft');
  await search.fill('no-such-file');
  await page.locator('.filter-empty button').press('Enter');
  await page.locator('.finding').nth(4).waitFor();
  await page.setViewportSize({ width: 960, height: 620 });
  await shot('08-compact', '.finding');
  await page.locator('.lang button').last().press('Enter');
  await page.waitForFunction(() => !!window.finishScan);
  await page.evaluate(() => window.finishScan());
  await page.getByRole('tab', { name: /Diagnosis/ }).waitFor();
  await page.locator('.case-actions .primary:enabled').waitFor();
  assert.equal(await page.locator('.main').evaluate((el) => el.scrollWidth > el.clientWidth), false);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.finding').filter({ hasText: 'helperA.ts' }).first().press('Enter');
  await page.locator('.summary-toggle').press('Enter');
  await shot('10-english', '.detail .live-snippet');
  await page.locator('.summary-toggle').press('Enter');
}

// Exercise failure and recovery without writing a config or modifying the fixture.
async function checkStates(page) {
  const rescan = async (state) => {
    await page.locator('.case-actions .primary').press('Enter');
    await page.waitForFunction(() => !!window.finishScan);
    await page.evaluate((s) => window.finishScan(s), state);
    await page.locator('.case-actions .primary:enabled').waitFor();
  };
  await rescan('incomplete');
  await page.locator('.clean-state h2.warn').waitFor();
  assert.deepEqual(await page.locator('.layer-score').allTextContents(), ['—', '—', '—', '—']);
  assert.equal(await page.locator('.detail .live-snippet').count(), 0);
  await page.locator('.clean-state [role=status]').waitFor();
  await rescan('clean');
  await page.getByRole('heading', { name: /No findings/ }).waitFor();
  await rescan('error');
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await page.waitForFunction(() => !!window.finishScan);
  await page.evaluate(() => window.finishScan('missing'));
  await page.getByRole('heading', { name: /no configuration/ }).waitFor();
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await page.locator('.json').waitFor();
  await page.locator('.wordmark').press('Enter');
  await page.locator('.welcome').waitFor();
  assert.equal(await page.locator('.recent').count(), 1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await page.locator('.ecg').evaluate(el => getComputedStyle(el).animationName), 'none');
}

async function capture() {
  const { html, payload } = engineData();
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
  try {
    const page = await browser.newPage({
      locale: 'es-MX',
      colorScheme: process.env.THEME || 'dark',
      viewport: { width: 1280, height: 800 },
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await installBridge(page, html, payload);
    async function shot(name, selector) {
      await page.locator(selector).first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' });
      console.log(name);
    }
    await page.goto(app + 'index.html');
    await shot('01-bienvenida', '.welcome');
    await page.locator('.dropzone button').press('Enter');
    await shot('02-analisis', '.loading');
    await page.evaluate(() => window.finishScan());
    await page.locator('.finding').filter({ hasText: 'helperA.ts' }).first().press('Enter');
    await shot('03-hallazgos', '.detail .live-snippet');
    for (const [tab, name, selector] of [
      ['graph', '04-grafo', '.graph-view svg circle'],
      ['doctor', '05-doctor', '.status-line'],
      ['config', '06-config', '.page-inner h3'],
    ]) {
      await page.locator('[data-tour=tab-' + tab + ']').press('Enter');
      await shot(name, selector);
    }
    await checkNavigation(page, shot);
    await checkStates(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(app + 'report.html');
    await shot('07-informe', 'svg circle');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
capture().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
