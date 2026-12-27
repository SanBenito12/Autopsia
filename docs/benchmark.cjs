// node benchmark.cjs — Node 26, Git and npm. Runs entirely in a new temporary folder.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "autopsia-bench-"));
console.log("Working directory:", root);
function run(cwd, program, args) {
  return execFileSync(program, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}
run(root, "npm", [
  "install",
  "--ignore-scripts",
  "--no-audit",
  "--no-fund",
  "autopsia-rn@0.6.0",
]);
const cli = path.join(root, "node_modules/.bin/autopsia");
const config = path.join(root, "benchmark.json");
fs.writeFileSync(
  config,
  JSON.stringify({
    dataAccessModules: [],
    noDirectDataAccessIn: [],
    layers: [{ name: "src", patterns: ["src/*"], allowedDependencies: [] }],
    ignore: [
      "tests",
      "fixtures",
      "desktop",
      "examples",
      "docs",
      "demo",
      "benchmarks",
    ],
  }),
);
for (const [repo, commit] of [
  ["SanBenito12/Autopsia", "c6ed76e6626b8d0f4dc4f1bd1df7d0f8acfb9d06"],
  ["pmndrs/zustand", "6fd8b3920fcfeab8d3b977db40e548ff66e5264b"],
]) {
  const cwd = path.join(root, repo.split("/")[1]);
  fs.mkdirSync(cwd);
  run(cwd, "git", ["init", "-q"]);
  run(cwd, "git", [
    "fetch",
    "--depth",
    "1",
    "https://github.com/" + repo + ".git",
    commit,
  ]);
  run(cwd, "git", ["checkout", "--detach", "FETCH_HEAD"]);
  const times = [];
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    const output = run(cwd, cli, [
      "scan",
      ".",
      "-c",
      config,
      "--format",
      "json",
    ]);
    if (i) times.push(Math.round(performance.now() - start));
    else console.log(output);
  }
  times.sort((a, b) => a - b);
  console.log(repo, times, "median (ms)", times[2]);
}
