# Ready for production?

English · [Español](publish.es.md)

Autopsia answers one question: can you publish? There are four answers.

| Answer | What it means |
|---|---|
| **Ready for production** | Everything on the list passed on that exact commit |
| **Not ready** | Something fails. What to fix first is at the top |
| **Needs review** | Nothing fails for sure, but there are possible bugs nobody has looked at yet |
| **Not checked** | Nothing fails, but part of it is unproven: the tests have not run or some code could not be read |

"Ready" does not mean there are no bugs: no tool can promise that.

## Quick or complete

The quick check reads your code and takes seconds. It can say that something fails, but never that it is ready:

```bash
npx github:SanBenito12/Autopsia
```

The complete one also runs the scripts in your `package.json`. It is the only one that can say "Ready", and the command exits with 0 only then:

```bash
npx github:SanBenito12/Autopsia ready
```

```text
  READY FOR PRODUCTION
  Everything passed on commit 532ab7363e.
  Hono 4
  Branch development, commit 532ab7363e

  ✔ Code             1 warning can wait
  ✔ Types            npm run typecheck · 1.2s
  ✔ Lint             npm run lint · 1.1s
  ✔ Tests            npm run test · 1.9s · tests found: 1
  ✔ Build            npm run build · 0.9s
```

| Check | What it uses |
|---|---|
| Code | Autopsia's [rules](rules.md) |
| Types, lint and tests | Your scripts or, without them, the TypeScript, `astro check`, Vitest or Jest you have installed. Tests run on their own, after the rest. A test command that passes with no tests, or with tests that check nothing, does not count |
| Build | `android/gradlew assembleRelease` or your `build` script. Only once nothing before it fails |
| Screens (optional) | Your `test:e2e` script, or [Maestro](https://maestro.dev) if there is a `.maestro` folder and an open emulator |
| Plan (optional) | [`autopsia.plan.json`](commands.md#how-much-is-left-autopsia-progress), at 100% |

An API in TypeScript may not need a build; an app with screens does. Anything that could not be checked is reported as pending, never as passed. If what is missing belongs to your computer (the dependencies, the Prisma client, a variable or the database), it says so with the command that solves it instead of blaming your code. It runs code from your project: use it only on projects you trust.

## What stops a release

Each finding says how certain it is:

| Certainty | What happens |
|---|---|
| Confirmed | It fails for sure or exposes something. **It stops the release** |
| Probable | Usually a bug. **It holds back "Ready"** until you fix it or say it is fine |
| Suggestion | It works, but could be better. It can wait |

Any import that skips the layers you declared stops the release. If you have not declared any, Autopsia uses the ones it sees in your folders only as suggestions and checks the rest: bugs, security and cycles. You do not need Clean Architecture.

Accepting today's findings with `accept` lets you keep working. A secret written in the code, a button that does nothing or a build signed with the debug key stop the release even if you accepted them.

A circle between files that works today and a test that proves nothing are probable too, but they can wait: they are not a bug in the app.

Did you look at a possible bug and it is fine? Accept only that one. In the app, with the **I checked it, it is fine** button; in the terminal:

```bash
npx github:SanBenito12/Autopsia accept --only src/api.ts:44
```

It is saved in `autopsia-baseline.json`, so your team sees it too. It stays visible and you can count it again.

If you prefer to leave the reason in the code, write it above the line:

```ts
// autopsia-ignore-next-line bug-risk -- the form shows the error
```

<a id="release"></a>
## From development to production: `autopsia release`

Compares the branch you work on with the one you publish and tells you what to do, in order:

```bash
npx github:SanBenito12/Autopsia release
```

```text
  development → staging
  Almost: staging has changes that development does not. Bring them first so you test what will really be published

  1 change would be published

  staging has 1 change that your branch does not
    · Fix negative prices

  What to do, in order
  1. Bring into a separate branch what staging has and development does not
       git switch development
       git switch -c sync-staging
       git merge staging
  2. Move that branch into development
       git switch development
       git merge sync-staging
  3. Check all of development: tests and build
       git switch development
       npx github:SanBenito12/Autopsia ready
  4. Move development into staging
       git switch staging
       git merge development
```

It also shows:

- the files Git cannot merge on its own and what each side changed;
- the new problems that would reach production;
- the variables production does not use yet, the migrations and the routes that would disappear.

**It only reads.** It merges no branches, changes no files and uploads nothing: the commands are for you to copy. The merge is tried in a temporary folder.

It picks the branches by name: you work on `development`, `develop` or the current one, and publish to `staging`, `production` or `main`. If yours are different, use `--from` and `--to`, or [save them in the configuration](configuration.md#release).

| Option | What it does |
|---|---|
| `--from development` | Branch you work on |
| `--to staging` | Branch that gets published |
| `-o release.json` | Saves the result as JSON |

It needs Git 2.38 or later. It compares with what your computer knows about GitHub; if that is days old, the first step will be `git fetch`.

## What it does not do

It does not build iOS, try the app on a real phone or measure its speed: warnings about smoothness come from reading the code. It cannot know whether the value a test expects is the right one, nor see a logic error that no test covers: [`autopsia tests`](commands.md) shows you those gaps. At the end, `ready` lists what your project leaves out.
