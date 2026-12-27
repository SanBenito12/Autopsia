const parseJson = require('../parse-json.cjs');
// node scripts/fase1/measure.cjs results.json local=dist/index.js [other=...]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, fork } = require('node:child_process');
const { once } = require('node:events');
const assert = require('node:assert/strict');

const [, , destination, ...variants] = process.argv;
if (!destination || !variants.length) throw Error('Expected output.json and label=path/to/cli.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'autopsia-phase1-'));
const output = path.join(tmp, 'scan.json');
const commits = {
  Autopsia: 'c6ed76e6626b8d0f4dc4f1bd1df7d0f8acfb9d06',
  zustand: '6fd8b3920fcfeab8d3b977db40e548ff66e5264b',
};
const data = {
  node: process.version,
  platform: process.platform,
  cpu: os.cpus()[0].model,
  ramMiB: Math.round(os.totalmem() / 1048576),
  commits,
  results: {},
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, encoding: 'utf8', timeout: 120000 }).trim();

function prepare() {
  for (const [name, commit] of Object.entries(commits)) {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir);
    const source =
      name === 'Autopsia' ? process.cwd() : process.env.ZUSTAND_REPO || 'https://github.com/pmndrs/zustand.git';
    run(dir, 'git', ['init', '-q']);
    run(dir, 'git', ['fetch', '-q', '--depth=1', source, commit]);
    run(dir, 'git', ['checkout', '-q', '--detach', 'FETCH_HEAD']);
    assert.equal(run(dir, 'git', ['rev-parse', 'HEAD']), commit);
  }
  fs.writeFileSync(
    path.join(tmp, 'benchmark.json'),
    JSON.stringify({
      layers: [{ name: 'src', patterns: ['src/*'], allowedDependencies: [] }],
      dataAccessModules: [],
      noDirectDataAccessIn: [],
      ignore: ['tests', 'fixtures', 'desktop', 'examples', 'docs', 'demo', 'benchmarks'],
    }),
  );
}
function summary(samples) {
  const values = samples.map((x) => x.ms).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return {
    medianMs: (values[middle] + values[middle - 1]) / 2,
    maxMs: values.at(-1),
    peakKiB: Math.max(...samples.map((x) => x.peakKiB)),
    samples,
  };
}
function metrics(dir) {
  const report = parseJson(fs.readFileSync(output, 'utf8'), output);
  const a = report.analysis;
  const sources = run(dir, 'git', ['ls-files', '--', '.'])
    .split('\n')
    .filter((f) => /\.[cm]?[jt]sx?$/i.test(f));
  const included = new Set(report.graph.map((n) => n.path.replaceAll('\\', '/')));
  return {
    included: report.totalFiles,
    excluded: sources.filter((f) => !included.has(f)).length,
    classified: a.classifiedFiles,
    complete: a.complete,
    resolved: a.resolvedInternalDependencies,
    pending: a.unresolvedInternalDependencies,
    findings: report.violations.length,
  };
}
async function watchEdits({ dir, child, exit, next, samples, counts }) {
  const file = path.join(dir, 'src/presentation/screens/helperB.ts');
  const original = fs.readFileSync(file, 'utf8');
  try {
    for (let edit = 0; edit <= 30; edit++) {
      await wait(120);
      const done = next();
      const begin = performance.now();
      fs.writeFileSync(file, original + '\n// edit ' + edit + '\n');
      const memory = await done;
      if (edit) samples.push({ ms: Math.round(performance.now() - begin), ...memory });
      assert.deepEqual(metrics(dir), counts);
    }
  } finally {
    child.kill();
    await exit;
    fs.writeFileSync(file, original);
  }
}
function launch(cli, dir, config, watch) {
  return fork(cli, ['scan', '.', '-c', config, '-o', output, ...(watch ? ['--watch'] : [])], {
    cwd: dir,
    execArgv: ['--require', require.resolve('./probe.cjs')],
    env: { ...process.env, SCAN_OUTPUT: output },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
}
async function measure(cli, dir, watch = false) {
  const config = dir.endsWith('sample-app') ? 'autopsia.config.json' : path.join(tmp, 'benchmark.json');
  const samples = [];
  let counts;
  for (let i = 0; i < (watch ? 1 : 11); i++) {
    const start = performance.now();
    const child = launch(cli, dir, config, watch);
    const exit = once(child, 'exit');
    const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
    try {
      const next = async () => {
        const [message] = await Promise.race([once(child, 'message'), exit]);
        assert.ok(message?.peakKiB, 'CLI exited before saving the report');
        return message;
      };
      const memory = await next();
      if (!watch) {
        assert.equal((await exit)[0], 0);
        if (i) samples.push({ ms: Math.round(performance.now() - start), ...memory });
      }
      counts ??= metrics(dir);
      assert.deepEqual(metrics(dir), counts);
      if (watch) {
        await watchEdits({ dir, child, exit, next, samples, counts });
      }
    } finally {
      clearTimeout(timer);
      if (child.exitCode === null && !child.signalCode) child.kill();
    }
  }
  return { counts, ...summary(samples) };
}
async function main() {
  prepare();
  for (const variant of variants) {
    const sep = variant.indexOf('=');
    assert.ok(sep > 0);
    const label = variant.slice(0, sep),
      cli = path.resolve(variant.slice(sep + 1));
    const result = (data.results[label] = { version: run(tmp, process.execPath, [cli, '--version']) });
    for (const name of process.env.SCENARIOS?.split(',') ?? ['Autopsia', 'zustand', 'sample-app', 'watch']) {
      const dir = path.join(tmp, ...(commits[name] ? [name] : ['Autopsia', 'fixtures', 'sample-app']));
      result[name] = await measure(cli, dir, name === 'watch');
      console.log(label, name, result[name].medianMs);
      fs.writeFileSync(destination, JSON.stringify(data, null, 2) + '\n');
    }
  }
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(tmp, { recursive: true, force: true }));
