// Independiente de measure.cjs para no cargar el proceso que mide la latencia.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createScanSession, scanProject } = require('../../dist/api');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-parity-'));
const session = createScanSession('on');
function comparable(scan) {
  assert.equal(scan.ok, true);
  scan.result.scannedAt = '';
  return scan;
}
try {
  fs.cpSync(path.resolve(__dirname, '../../fixtures/sample-app'), root, { recursive: true });
  const file = path.join(root, 'src/presentation/screens/helperB.ts');
  const original = fs.readFileSync(file, 'utf8');
  const edits = [];
  assert.deepStrictEqual(comparable(session.scan(root)), comparable(scanProject(root)));
  for (let i = 1; i <= 30; i++) {
    const text = i % 3 === 0 ? 'export const b = () => ' + i : original.replace('1;', i + ';');
    fs.writeFileSync(file, text + '\n// edit ' + i + '\n');
    const result = comparable(session.scan(root));
    assert.deepStrictEqual(result, comparable(scanProject(root)), 'edit ' + i);
    assert.ok(!session.disabled && session.reused > 0 && session.reused < result.result.totalFiles);
    edits.push({ edit: i, reused: session.reused, findings: result.allViolations.length });
  }
  console.log(JSON.stringify({ differences: 0, edits }, null, 2));
} finally {
  session.clear();
  fs.rmSync(root, { recursive: true, force: true });
}
