const parseJson = require('../parse-json.cjs');
// Verify the compiled CLI on a disposable project. Never rewrite the public fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-ci-'));
const src = path.join(root, 'src');
const config = path.join(root, 'autopsia.config.json');
const baseline = path.join(root, 'autopsia-baseline.json');
const extra = path.join(src, 'presentation/screens/Extra.tsx');
const cli = path.resolve(__dirname, '../../dist/index.js');
function check(expected, ...flags) {
  const child = spawnSync(process.execPath, [cli, 'scan', '.', '--format', 'json', ...flags], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: 'false' },
  });
  assert.equal(child.status, expected, child.stderr);
  return expected === 2 ? null : parseJson(child.stdout, 'CLI');
}
try {
  check(2, '--ci');
  const fixture = path.resolve(__dirname, '../../fixtures/sample-app');
  fs.cpSync(path.join(fixture, 'src'), src, { recursive: true });
  fs.writeFileSync(
    config,
    JSON.stringify({
      ...parseJson(fs.readFileSync(path.join(fixture, 'autopsia.config.json'), 'utf8'), 'config'),
      strict: true,
    }),
  );
  assert.equal(check(1, '--ci').violations.length, 5);
  check(0, '--update-baseline');
  const original = fs.readFileSync(baseline);
  assert.equal(check(0, '--ci').tolerated.length, 5);
  fs.writeFileSync(extra, "import axios from 'axios';\n");
  assert.deepEqual(
    check(1, '--ci').violations.map((v) => v.rule),
    ['direct-data-access'],
  );
  fs.writeFileSync(extra, "import { gone } from './gone';\n");
  const incomplete = check(1, '--ci');
  assert.equal(incomplete.analysis.complete, false);
  assert.deepEqual(incomplete.violations, []);
  fs.writeFileSync(extra, 'export const title = "ok";\n');
  assert.equal(check(0, '--ci').analysis.complete, true);
  assert.deepEqual(fs.readFileSync(baseline), original);
  console.log('CLI exit codes, strict coverage and baseline verified.');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
