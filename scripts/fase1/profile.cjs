// Isolated diagnostic process. Install timers before loading the compiled API.
// Wall times include nested calls and must not be summed.
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.argv[2] || 'fixtures/sample-app');
const phases = {};
function timed(target, method) {
  const fn = target[method];
  assert.equal(typeof fn, 'function', method);
  const stat = (phases[method] = { calls: 0, ms: 0 });
  target[method] = function (...args) {
    const start = performance.now();
    try {
      return fn.apply(this, args);
    } finally {
      stat.calls++;
      stat.ms += performance.now() - start;
    }
  };
}

const { Project } = require('ts-morph');
timed(Project.prototype, 'addSourceFileAtPathIfExists');
timed(require('../../dist/infrastructure/source-files'), 'inventorySources');
timed(require('../../dist/infrastructure/imports/dependencies'), 'resolveImports');
timed(require('../../dist/infrastructure/quality'), 'collectCodeFacts');
timed(require('../../dist/infrastructure/checks/duplicates'), 'duplicateFunctionFacts');
timed(require('../../dist/infrastructure/scanner'), 'analyze');
timed(require('../../dist/domain/rules/run'), 'runRules');
timed(require('../../dist/application/scan'), 'scanProject');
const api = require('../../dist/api');
timed(api, 'generateHtml');
const scan = api.scanProject(root);
if (!scan.ok) throw Error(scan.error.message);
api.generateHtml(scan.result);
for (const stat of Object.values(phases)) {
  assert.ok(stat.calls > 0, 'Missing probe: check compiled imports');
  stat.ms = Number(stat.ms.toFixed(2));
}
console.log(JSON.stringify({ files: scan.result.totalFiles, phases }, null, 2));
