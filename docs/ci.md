# CI with GitHub Actions

English · [Español](ci.es.md)

On every pull request, Autopsia compares your branch with the target one and only counts what you add. If a new error appears, the check fails and points at its line. What was already there stays visible without getting in the way.

## The quick way

```bash
npx github:SanBenito12/Autopsia setup-ci
```

Creates `.github/workflows/autopsia.yml` with your branches (`development`, `staging`, `main`…), your package manager (npm, pnpm, yarn or Bun) and your Node version. With `--dry-run` it shows the file without writing it.

## Writing it by hand

```yaml
name: Autopsia
on:
  pull_request:
  push:
    branches: [main]
jobs:
  autopsia:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - name: Check the project
        run: npx --yes github:SanBenito12/Autopsia ci --format github --html autopsia-report.html
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: autopsia-report
          path: autopsia-report.html
```

`fetch-depth: 0` brings the whole history: without it there is nothing to compare with and every problem counts. Outside a pull request, name the branch with `--base main`.

To keep an update from changing the result without notice, pin a commit: `github:SanBenito12/Autopsia#` followed by its identifier. `if: always()` keeps the report when the check fails, which is when you want it most. If your tsconfig extends a package, install dependencies first.

## Projects with debt

1. On your machine, once, create the configuration and accept what is there:

   ```bash
   npx github:SanBenito12/Autopsia init
   npx github:SanBenito12/Autopsia accept
   ```

2. Commit `autopsia.config.json` and `autopsia-baseline.json`.
3. When you fix something, run `accept` again in the same pull request, so it cannot come back.

The file should shrink over time. If a change makes it grow, that is a decision the team should discuss. Never run `accept` inside CI: it would accept new errors.

## Findings in the Security tab

With the SARIF format, GitHub keeps the history of each finding under *Security → Code scanning*. It is free for public repositories.

```yaml
permissions:
  contents: read
  security-events: write
steps:
  - uses: actions/checkout@v4
  - run: npx --yes github:SanBenito12/Autopsia ci --format sarif > autopsia.sarif
  - uses: github/codeql-action/upload-sarif@v4
    if: always()
    with:
      sarif_file: autopsia.sarif
```

## Before publishing

`ci` tells whether a change makes the project worse. To know whether the version is ready, with your tests and your build, use `ready` on the branch you publish:

```yaml
- run: npm ci
- run: npx --yes github:SanBenito12/Autopsia ready
```

On your computer, [`autopsia release`](publish.md#release) tells you what is missing to get from one branch to another.

## What makes the check fail

- New errors.
- An incomplete analysis, if your configuration has `strict: true`: files without a layer, imports that cannot be found or a tsconfig that does not load.

Warnings do not fail it. To limit them, use `--max-warnings 0`. Exit codes are listed in [Commands](commands.md#exit-codes).

## Validating a change to Autopsia

If you contribute to the project, use Node 22 or 24: `npm ci`, `npm test`, `npm run scan:self`, `npm run build`, `npm run test:package` and `npm run docs:check`.
