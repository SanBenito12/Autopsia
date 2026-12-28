# Getting started

English · [Español](getting-started.es.md)

Autopsia reads your project and tells you whether it is ready for production: what stops it, where it is and how to fix it. It understands React Native, Next.js, Astro, NestJS, Hono and any TypeScript or JavaScript project. Everything runs on your machine: your code is never uploaded.

You need Node 18 or later. There is nothing to install.

## 1. Check your project

From your app's folder:

```bash
npx github:SanBenito12/Autopsia
```

The first time takes a little longer, because it is downloaded from GitHub and compiled on your computer. With npm 12, type `npx --allow-git=all` instead of `npx`; otherwise you will see the error `EALLOWGIT`.

You will see one answer, the reason and up to three things to fix first. With `--all` you see everything.

If you have no configuration, Autopsia recognizes your layers from the folder names and offers to save them to `autopsia.config.json`. Accept them if they match your project. If you use no layers, it still checks bugs, security and cycles.

## 2. Check everything

```bash
npx github:SanBenito12/Autopsia ready
```

The first check only reads the code. `ready` also runs your types, lint, tests and build, and it is the only one that can say "Ready for production". [What it checks and what it does not](publish.md).

## 3. See it in the browser

```bash
npx github:SanBenito12/Autopsia view
```

Opens an HTML file with the same result and a map of your files, grouped by layer. Red lines are imports that should not be there. The file works offline and can be shared; check first that its paths reveal nothing private. [See an example](https://sanbenito12.github.io/Autopsia/report.html).

Prefer a window to a terminal? Use the [desktop app](desktop.md).

<a id="adopting-autopsia-in-a-legacy-project"></a>
## 4. Accept today, block what is new

You do not have to fix everything before you start. Accept the current findings once:

```bash
npx github:SanBenito12/Autopsia accept
```

This creates `autopsia-baseline.json`. Commit it next to `autopsia.config.json`. From then on only new findings fail; accepted ones stay visible in every check.

When you fix something, run `accept` again and commit the file in the same change. Do not automate it in CI: it would accept new errors too.

## 5. Protect your pull requests

```bash
npx github:SanBenito12/Autopsia setup-ci
```

Creates the GitHub Actions workflow. Each pull request gets new errors on the line that causes them. See [CI](ci.md) for details.

## What the results mean

- **Ready, not ready, needs review or not checked.** The answer. "Ready" only appears after `ready`.
- **Block the release.** They fail for sure, expose something or skip the layers you declared.
- **Need your eyes.** Possible bugs that depend on your case. They hold back "Ready" until you fix them or accept them one by one.
- **Can wait.** Possible improvements: they do not change the answer.
- **Parts of the code nobody read.** An import that cannot be found or a tsconfig that does not load. Installing the dependencies is often enough; `npx github:SanBenito12/Autopsia doctor` says which ones.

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

This is static analysis: it finds known patterns by reading code, without running it. It does not prove your app is free of bugs or replace TypeScript, ESLint or your tests. To gather all of that into one result, use `npx github:SanBenito12/Autopsia ready`.

## Next

- [Ready for production?](publish.md)
- [What it checks in each technology](stack.md)
- [Every command](commands.md)
- [Configuration](configuration.md)
- [Rules, with examples and fixes](rules.md)
