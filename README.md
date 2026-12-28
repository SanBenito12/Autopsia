<p align="center"><img src="https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/logo.png" alt="" width="96" height="96"></p>
<h1 align="center">Autopsia</h1>
<p align="center">Tells you whether your project is ready for production, what stops it and how to fix it.</p>
<p align="center">English · <a href="README.es.md">Español</a> · <a href="https://sanbenito12.github.io/Autopsia/">Website</a> · <a href="https://sanbenito12.github.io/Autopsia/guide/">Docs</a> · <a href="https://sanbenito12.github.io/Autopsia/report.html">Live report</a></p>

[![CI](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml/badge.svg)](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Autopsia reads your project and answers **ready**, **not ready**, **needs review** or **not checked**, always with the reason and the exact line. “Ready” only appears if the analysis, types, lint, tests and build of that commit passed. It understands React Native, Next.js, Astro, NestJS, Hono and any TypeScript project, whether or not you use Clean Architecture. It runs on your machine and never uploads code.

```bash
npx github:SanBenito12/Autopsia
```

You need Node 18 or later. For now it runs from GitHub: the first time takes a little longer, because it is compiled on your computer. With npm 12, type `npx --allow-git=all` instead of `npx`. npm still has version 0.6.0, under the name `autopsia-rn`. If the project has no configuration, Autopsia detects your layers and offers to save them.

![Checking the sample app from the terminal](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/demo.png)

## Commands

| Command | What it does |
|---|---|
| `npx github:SanBenito12/Autopsia` | Checks the current folder and tells you what to fix first |
| `npx github:SanBenito12/Autopsia ready` | Also runs your types, lint, tests and build, and says whether it is ready |
| `npx github:SanBenito12/Autopsia release` | Compares your branch with production and gives you the steps in order |
| `npx github:SanBenito12/Autopsia view` | Opens the web report with the map of your project |
| `npx github:SanBenito12/Autopsia watch` | Checks again every time you save |
| `npx github:SanBenito12/Autopsia accept` | Accepts today’s findings, so only new ones fail |
| `npx github:SanBenito12/Autopsia compare before.json` | Shows what improved and what got worse |
| `npx github:SanBenito12/Autopsia ci` | For CI: fails if a change adds errors |
| `npx github:SanBenito12/Autopsia setup-ci` | Creates the GitHub Actions workflow |
| `npx github:SanBenito12/Autopsia doctor` | Explains what is missing for a complete analysis |
| `npx github:SanBenito12/Autopsia verify` | Like `ready`, but without building |
| `npx github:SanBenito12/Autopsia progress` | Measures how much is really done, piece by piece |
| `npx github:SanBenito12/Autopsia tests` | Breaks your code in a copy and sees whether your tests notice |

Every option is in the [command guide](https://sanbenito12.github.io/Autopsia/guide/commands.html). The older `scan --ci`, `scan --watch` and `scan --update-baseline` still work. The terminal uses your system’s language; `--lang en` or `--lang es` changes it.

## What it checks

Each finding says whether it is confirmed, probable or a suggestion. Confirmed ones, and the layers you declared, stop a release; probable ones hold back “Ready” until someone looks at them. [What it looks at in each technology](https://sanbenito12.github.io/Autopsia/guide/stack.html).

| Rule | Example |
|---|---|
| `dependency-direction` | The domain imports a data implementation |
| `direct-data-access` | A screen calls `axios`, `fetch()` or `AsyncStorage` directly |
| `forbidden-external` | The domain imports React |
| `circular-deps` | A chain of imports that returns to its starting file |
| `feature-boundaries` | A feature uses another one’s internal files |
| `domain-purity` | `fetch`, `window` or JSX inside the domain |
| `react-hooks` | Conditional hooks; effects that run forever |
| `security` | Tokens in `localStorage`, `eval`, SQL built from text, secrets in the code |
| `bug-risk` | Unhandled promises, missing `key`, mutated state |
| `memory-leak` | Timers or listeners that are never cleaned up |
| `render-bottleneck` | Work repeated on every render; state copied by an effect |
| `runtime-safety` | `JSON.parse()` without `try/catch`, loading states that never end |
| `scrollview-map`, `flatlist-performance` | Long lists that render every row |
| `component-size`, `clean-code` | Files and functions that are too long or complex, `any`, copied code |
| `unused-export` | An exported function that nobody imports |
| `contracts` | A Hono or Express route that skips what you declared: validation, session… |
| `test-quality` | Tests that stay green without checking anything |
| `broken-flow` | Navigating to a screen that does not exist, text outside `<Text>`, an undeclared permission, a route hidden by another |
| `api-calls` | The app calls a route your backend does not have |
| `unfinished` | A button that looks finished and does nothing |
| `release-ready` | `localhost` in the app, a release signed with the debug key, open routes |

Each rule can be `error`, `warning` or `off`. [What each one detects and how to fix it](https://sanbenito12.github.io/Autopsia/guide/rules.html).

Rules adapt to the closest `package.json`: a web package gets no React Native advice. TypeScript, JavaScript and Astro are analyzed; `.vue` and `.svelte` files are not read and leave the result as “not checked”. It works with your own layers, [Feature-Sliced Design](https://sanbenito12.github.io/Autopsia/guide/feature-sliced.html), [isolated features](https://sanbenito12.github.io/Autopsia/guide/features.html), [Expo Router](https://sanbenito12.github.io/Autopsia/guide/expo-router.html) and [Hono or Express backends](https://sanbenito12.github.io/Autopsia/guide/hono.html).

![The dependency map of the sample app](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/graph.png)

## Desktop app

The same check in a window: a summary of what matters, each finding next to its code and the steps to get from your branch to production.

| Your computer | File |
|---|---|
| Mac with Apple silicon (M1 or later) | [`Autopsia-0.9.0-arm64.dmg`](https://github.com/SanBenito12/Autopsia/releases/download/v0.9.0/Autopsia-0.9.0-arm64.dmg) |
| Mac with Intel | [`Autopsia-0.9.0.dmg`](https://github.com/SanBenito12/Autopsia/releases/download/v0.9.0/Autopsia-0.9.0.dmg) |
| 64-bit Linux | [`Autopsia-0.9.0.AppImage`](https://github.com/SanBenito12/Autopsia/releases/download/v0.9.0/Autopsia-0.9.0.AppImage) |

macOS asks for one extra step the first time, because the app is not signed by Apple yet. [How to install it](https://sanbenito12.github.io/Autopsia/guide/desktop.html).

## In CI

```yaml
- uses: actions/checkout@v7
  with: { fetch-depth: 0 }
- uses: actions/setup-node@v7
  with: { node-version: 24 }
- run: npx --yes github:SanBenito12/Autopsia ci
```

In a pull request only what that change adds counts. `setup-ci` writes the file with your branches and package manager. The [CI guide](https://sanbenito12.github.io/Autopsia/guide/ci.html) also covers the HTML report and GitHub’s Security tab.

## How far it goes

“Ready” means everything on the list passed, not that the app has no bugs: no tool can promise that. Autopsia does not try the app on a real phone or know whether a test expects the right value. [What it checks and what it does not](https://sanbenito12.github.io/Autopsia/guide/publish.html).

The sample app has eight files and five intentional findings. You can [reproduce the fix](https://github.com/SanBenito12/Autopsia/blob/main/docs/before-after.md) that takes it from five to four.

Did something not fit your project? [Open an issue](https://github.com/SanBenito12/Autopsia/issues) with your folder structure and the finding you disagree with. Remove private code first.

MIT © Salvador Castillo
