<p align="center"><img src="https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/logo.png" alt="" width="96" height="96"></p>
<h1 align="center">Autopsia</h1>
<p align="center">Find out what’s killing your React Native and TypeScript code.</p>
<p align="center">English · <a href="README.es.md">Español</a> · <a href="https://sanbenito12.github.io/Autopsia/">Website</a> · <a href="https://sanbenito12.github.io/Autopsia/guide/">Docs</a> · <a href="https://sanbenito12.github.io/Autopsia/report.html">Live report</a></p>

[![CI](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml/badge.svg)](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/autopsia)](https://www.npmjs.com/package/autopsia)
[![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Autopsia reads your project and shows which imports break your architecture, where memory leaks and which patterns tend to end in a bug. Accept today’s findings, and from then on only new ones fail. It runs on your machine and never uploads code.

```bash
npx autopsia
```

You need Node 18 or later. The package used to be called `autopsia-rn`; that name still works and gets the same versions. If the project has no configuration, Autopsia detects your layers and offers to save them.

![Checking the sample app from the terminal](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/demo.png)

## Commands

| Command | What it does |
|---|---|
| `npx autopsia` | Checks the current folder |
| `npx autopsia view` | Opens the interactive graph in the browser |
| `npx autopsia watch` | Checks again every time you save |
| `npx autopsia accept` | Accepts today’s findings, so only new ones fail |
| `npx autopsia compare before.json` | Shows what improved and what got worse |
| `npx autopsia ci` | For CI: fails if there are new errors |
| `npx autopsia setup-ci` | Creates the GitHub Actions workflow |
| `npx autopsia doctor` | Explains what is missing for a complete analysis |
| `npx autopsia verify` | Also runs your types, lint and tests, and gives one verdict |

Every option is in the [command guide](https://sanbenito12.github.io/Autopsia/guide/commands.html). The older `scan --ci`, `scan --watch` and `scan --update-baseline` still work. The terminal uses your system’s language; `--lang en` or `--lang es` changes it.

## What it checks

| Rule | Example |
|---|---|
| `dependency-direction` | The domain imports a data implementation |
| `direct-data-access` | A screen calls `axios`, `fetch()` or `AsyncStorage` directly |
| `forbidden-external` | The domain imports React |
| `circular-deps` | A chain of imports that returns to its starting file |
| `feature-boundaries` | A feature uses another one’s internal files |
| `domain-purity` | `fetch`, `window` or JSX inside the domain |
| `react-hooks` | Conditional hooks; effects that run forever |
| `security` | Tokens in `localStorage`, `eval`, secrets in public variables |
| `bug-risk` | Unhandled promises, missing `key`, mutated state |
| `memory-leak` | Timers or listeners that are never cleaned up |
| `render-bottleneck` | Work repeated on every render; state copied by an effect |
| `runtime-safety` | `JSON.parse()` without `try/catch`, loading states that never end |
| `scrollview-map`, `flatlist-performance` | Long lists that render every row |
| `component-size`, `clean-code` | Files and functions that are too long or complex, `any`, copied code |
| `unused-export` | An exported function that nobody imports |

Each rule can be `error`, `warning` or `off`. [What each one detects and how to fix it](https://sanbenito12.github.io/Autopsia/guide/rules.html).

Rules adapt to the closest `package.json`: a web package gets no React Native advice. TypeScript and JavaScript are analyzed; `.vue`, `.svelte` and `.astro` files are reported as not analyzed. It works with your own layers, [Feature-Sliced Design](https://sanbenito12.github.io/Autopsia/guide/feature-sliced.html), [isolated features](https://sanbenito12.github.io/Autopsia/guide/features.html) and [Expo Router](https://sanbenito12.github.io/Autopsia/guide/expo-router.html).

![The dependency graph of the sample app](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/graph.png)

## Desktop app

The same check in a window, with each finding next to its code.

| Your computer | File |
|---|---|
| Mac with Apple silicon (M1 or later) | [`Autopsia-0.8.0-arm64.dmg`](https://github.com/SanBenito12/Autopsia/releases/latest/download/Autopsia-0.8.0-arm64.dmg) |
| Mac with Intel | [`Autopsia-0.8.0.dmg`](https://github.com/SanBenito12/Autopsia/releases/latest/download/Autopsia-0.8.0.dmg) |
| 64-bit Linux | [`Autopsia-0.8.0.AppImage`](https://github.com/SanBenito12/Autopsia/releases/latest/download/Autopsia-0.8.0.AppImage) |

macOS asks for one extra step the first time, because the app is not signed by Apple yet. [How to install it](https://sanbenito12.github.io/Autopsia/guide/desktop.html).

## In CI

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with: { node-version: 22 }
- run: npx --yes autopsia@0.8.0 ci
```

Commit `autopsia.config.json` and `autopsia-baseline.json` first. The [CI guide](https://sanbenito12.github.io/Autopsia/guide/ci.html) also covers the HTML report and GitHub’s Security tab.

## How far it goes

Autopsia is static analysis: it finds known patterns and broken architecture rules, but it cannot prove that an app has no bugs. ESLint, TypeScript and your tests are still needed.

The sample app has eight files and five intentional findings. You can [reproduce the fix](https://github.com/SanBenito12/Autopsia/blob/main/docs/before-after.md) that takes it from five to four.

Did something not fit your project? [Open an issue](https://github.com/SanBenito12/Autopsia/issues) with your folder structure and the finding you disagree with. Remove private code first.

MIT © Salvador Castillo
