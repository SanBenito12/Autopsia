const parseJson = require('../parse-json.cjs');
// Capture the actual desktop renderer with the bundled utility engine, without
// launching Finder or accessing user preferences. Run after building both targets.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const base = path.resolve(__dirname, '../..');
const fixture = path.join(base, 'fixtures/sample-app');
const renderer = path.join(base, 'desktop/out/renderer');
const output = path.resolve(process.argv[2] || 'docs/fase1/capturas');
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
            window.finishScan = () => resolve(scan);
          }),
        doctor: async () => doctor,
        readSnippet: async (_, file, line) => ({
          lines: snippets[file].map((l) => ({ ...l, active: l.num === line })),
        }),
      };
    },
    { root: virtualRoot, ...payload },
  );
}
async function capture() {
  const { html, payload } = engineData();
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
  try {
    const page = await browser.newPage({
      locale: 'es-MX',
      colorScheme: 'dark',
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
    await page.click('.dropzone button');
    await shot('02-analisis', '.loading');
    await page.evaluate(() => window.finishScan());
    await page.locator('.finding').filter({ hasText: 'helperA.ts' }).first().click();
    await shot('03-hallazgos', '.detail .live-snippet');
    for (const [tab, name, selector] of [
      ['graph', '04-grafo', '.graph-view svg circle'],
      ['doctor', '05-doctor', '.status-line'],
      ['config', '06-config', '.page-inner h3'],
    ]) {
      await page.click('[data-tour=tab-' + tab + ']');
      await shot(name, selector);
    }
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
