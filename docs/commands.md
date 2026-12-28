# Commands

English · [Español](commands.es.md)

Run them all from your project's folder with `npx github:SanBenito12/Autopsia`. To check another folder, add it at the end: `npx github:SanBenito12/Autopsia view apps/mobile`.

## Every day

| Command | What it does |
|---|---|
| `autopsia` | Checks the current folder and tells you what to fix first, even with no configuration |
| `autopsia --all` | The same, with every finding and the technical detail |
| `autopsia ready` | Also checks types, lint, tests and build: the one that says whether it is ready |
| `autopsia release` | What is missing to get from your branch to production |
| `autopsia view` | Opens the web report with the map of your project |
| `autopsia watch` | Checks again every time you save a file |
| `autopsia accept` | Accepts today's findings: only new ones will fail. `--only src/api.ts:44` accepts just what you reviewed |
| `autopsia compare before.json` | Shows what changed since an earlier report |
| `autopsia progress` | Measures how much is really done |

To compare, save a report first:

```bash
npx github:SanBenito12/Autopsia -o before.json
# …make your changes…
npx github:SanBenito12/Autopsia compare before.json
```

`compare` includes accepted findings and does not change what fails in CI.

## Setting up

| Command | What it does |
|---|---|
| `autopsia init` | Creates `autopsia.config.json` with the detected layers |
| `autopsia doctor` | Explains which files have no layer yet, and why |
| `autopsia setup-ci` | Creates the GitHub Actions workflow |

`init` takes `--preset react-native`, `expo`, `web`, `backend` or `feature-sliced`; without it, it picks one for your project. With `--dry-run` it shows the proposal and writes nothing. It never touches an existing configuration unless you pass `--force`.

`doctor` only checks readiness, not the rules. The console shows up to ten problems; `-o doctor.json` saves them all.

## In CI

| Command | What it does |
|---|---|
| `autopsia ci` | Checks and fails if there are new errors. In a pull request it only counts the ones it adds |
| `autopsia verify` | The same plus the project's own types, lint and tests |
| `autopsia tests` | Breaks your code in a copy and sees whether your tests notice |

`verify` runs the scripts in your `package.json`, so use it only on projects you trust. It skips scripts that rewrite files (`--fix`, `--write`) or never end (`--watch`). If something is missing, such as tests, the result is incomplete rather than passed. It does not build, so it never says "Ready" either: that is up to [`ready`](publish.md).

## How much is left? `autopsia progress`

Measures progress from what is in the code, not from what someone says they did. Start by creating the plan:

```bash
npx github:SanBenito12/Autopsia progress --init
```

That writes `autopsia.plan.json` with the screens and routes you already have and the ones your code asks for but do not exist yet. Add what is still to be built:

```json
{
  "goals": [
    { "name": "Sign in", "screens": ["Login"], "routes": ["POST /api/auth/login"] },
    { "name": "Pay", "screens": ["Checkout"], "routes": ["POST /api/orders"], "files": ["src/services/pay.ts"] }
  ]
}
```

Then `autopsia progress` shows the percentage, what is missing in each goal and what to do next:

```text
  ██████████░░░░░░░░░░░░░░░░░░░░ 33%
  2 of 6 pieces proven

  Sign in  ███████░░░ 66% 2/3
    ○ test · no test uses its files

  Pay  ░░░░░░░░░░ 0% 0/3
    ✖ screen Checkout · 1 to fix in src/screens/CheckoutScreen.tsx
    ○ route POST /api/orders · does not exist in the backend
    ○ test · no test uses its files
```

A piece counts when it exists and its file has no errors or unfinished parts (`unfinished`, `release-ready`), even if you accepted them with `accept`. Each goal also needs a test that imports its files; name others with `"tests": ["e2e/pay"]`, or use `"tests": false` if it needs none. In Expo Router and Next, write screens by their address: `"/login"`.

**With SpecKit:** it also reads `specs/*/tasks.md`. A ticked box only counts if the files it names exist and are clean.

| Option | What it does |
|---|---|
| `--init` | Creates the plan; never overwrites an existing one |
| `-w, --watch` | Measures again every time you save |
| `--min 80` | Exits with 1 if progress is lower |
| `-o progress.json` | Saves the result as JSON |

The percentage tells how much of the plan is proven. If something is not in the plan, it cannot be missed.

## Is everything ready? `autopsia ready`

Puts the analysis, types, lint, tests and build into one answer: ready, not ready, needs review or not checked. It is explained in [Ready for production?](publish.md), together with `autopsia release`.

## Are your tests useful? `autopsia tests`

A green test proves little if it would stay green with broken code. `tests` makes one change at a time, such as removing a validation or `requireAuth`, runs your tests and notes whether any of them fails:

```text
8 of 21 changes detected (38%)

Your tests stay green if you change:
  src/routes/admin.ts:4
    without  requireAuth
  src/services/users.ts:6
    without  if (age < 18) throw new Error('Must be an adult');

No test uses these files:
  src/services/mail.ts
```

It works in a temporary copy that it deletes at the end; your files are not touched. With Vitest and Jest it only runs the tests related to each file. With others, the whole `test` script for each change.

| Option | What it does |
|---|---|
| (none) | Checks the files you changed according to Git |
| `--all` | Checks the whole project |
| `--file src/users.ts` | Checks that file; can be repeated |
| `--max 60` | Tries more changes (30 by default), riskiest first |
| `--min 80` | Exits with 1 if fewer than 80% are detected |
| `--timeout 300` | Seconds in total (600 by default); when they run out it shows what it had time to try |

**Never use it against real data:** it runs your tests with broken code. If a variable such as `DATABASE_URL` points outside your computer, it stops. Set a test database in `.env.test`; if yours is remote but only for tests, add `--allow-remote-db`. It cannot detect other services, such as email or payments: mock them in your tests.

You do not need to reach 100%: some changes do not matter.

## scan: every option

The short commands are shortcuts for `scan`. When you need to combine options, use it directly:

| Option | What it does |
|---|---|
| `-c, --config <file>` | Another configuration (default `autopsia.config.json`) |
| `--tsconfig <file>` | tsconfig used to resolve aliases |
| `-o, --output <file>` | Saves the full report as JSON |
| `--all` | Shows every finding and the technical detail |
| `--html [file]` | Creates the web report (default `autopsia-report.html`) |
| `--open` | Opens the report when it finishes |
| `--ci` | Exits with 1 if there are new errors |
| `--max-warnings <n>` | With `--ci`, also fails on more than `n` new warnings |
| `--compare <file>` | Compares with an earlier JSON report |
| `--update-baseline` | Accepts the current findings |
| `--no-baseline` | Shows everything, accepted findings included |
| `-w, --watch` | Checks on every change |
| `--format <format>` | `cli`, `github`, `json` or `sarif` |

With `json` and `sarif` the output is only the report, so you can pipe it into another program.

| Shortcut | Same as |
|---|---|
| `autopsia view` | `autopsia scan --html --open` |
| `autopsia watch` | `autopsia scan --watch` |
| `autopsia accept` | `autopsia scan --update-baseline` |
| `autopsia compare before.json` | `autopsia scan --compare before.json` |
| `autopsia ci` | `autopsia scan --ci` |

The only difference: `autopsia`, `view` and `watch` work without a configuration, using the detected layers; `scan`, `accept`, `compare` and `ci` require one.

## Language

In a terminal it follows your system language (English or Spanish). In CI and when the output is redirected it is always English, so it does not change between machines. `--lang en` or `--lang es` wins over everything else, before or after the command.

JSON reports and the baseline always store the same text, whatever the language.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | All good. Outside `ci`, also when there are findings. In `ready`, only if it is ready |
| `1` | In CI, there are new errors or, with `strict: true`, the analysis is incomplete. In `doctor`, `verify` and `ready`, something is missing |
| `2` | It could not check: the configuration is missing or invalid, or the path does not exist |
