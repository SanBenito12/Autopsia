# Getting started

English · [Español](getting-started.es.md)

Autopsia reads your React Native, React or TypeScript project and tells you which dependencies break your architecture, where memory leaks and which patterns tend to become bugs. Everything runs on your machine: your code is never uploaded.

You need Node 18 or later. There is nothing to install.

## 1. Check your project

From your app's folder:

```bash
npx github:SanBenito12/Autopsia
```

The first time takes a little longer, because it is downloaded from GitHub and compiled on your computer. With npm 12, type `npx --allow-git=all` instead of `npx`; otherwise you will see the error `EALLOWGIT`.

If you have no configuration, Autopsia recognises your layers from the folder names and offers to save them to `autopsia.config.json`. Accept them if they match your project.

The result shows how much of the project could be checked, the findings with their file and line, and what to fix first.

## 2. See it as a graph

```bash
npx github:SanBenito12/Autopsia view
```

Opens an HTML file in your browser with every file grouped by layer. Red lines are imports that break a rule. The file works offline and can be shared; check first that its paths reveal nothing private. [See an example](https://sanbenito12.github.io/Autopsia/report.html).

Prefer a window to a terminal? Use the [desktop app](desktop.md).

<a id="adopting-autopsia-in-a-legacy-project"></a>
## 3. Accept today, block what is new

You do not have to fix everything before you start. Accept the current findings once:

```bash
npx github:SanBenito12/Autopsia accept
```

This creates `autopsia-baseline.json`. Commit it next to `autopsia.config.json`. From then on only new findings fail; accepted ones stay visible in every check.

When you fix something, run `accept` again and commit the file in the same change. Do not automate it in CI: it would accept new errors too.

## 4. Protect your pull requests

```bash
npx github:SanBenito12/Autopsia setup-ci
```

Creates the GitHub Actions workflow. Each pull request gets new errors on the line that causes them. See [CI](ci.md) for details.

## What the results mean

- **Coverage.** Share of files that belong to a layer. A file without a layer is not checked against dependency rules, so low coverage means the configuration needs work. `npx github:SanBenito12/Autopsia doctor` lists the missing files.
- **Layer health.** Share of files without findings, accepted ones included. It is not an overall quality score.
- **Complete analysis.** Every file has exactly one layer and every internal import was found. With `strict: true`, an incomplete analysis also fails in CI.

<a id="what-is-clean-architecture"></a>
## What is Clean Architecture?

Splitting code into layers and deciding who may use whom:

```text
presentation → domain ← data
                  ↑       ↓
             infrastructure
```

The interface calls the domain's use cases. Data and infrastructure fulfil contracts the domain defines. The domain knows nothing about React or the network. You can change your API without touching screens, and test logic without mounting the app.

Autopsia checks the layers you define; it does not require these names or this shape.

## What it does not do

This is static analysis: it finds known patterns by reading code, without running it. It does not prove your app is free of bugs or replace TypeScript, ESLint or your tests. To gather all of that into one result, use `npx github:SanBenito12/Autopsia verify`.

## Next

- [Every command](commands.md)
- [Configuration](configuration.md)
- [Rules, with examples and fixes](rules.md)
