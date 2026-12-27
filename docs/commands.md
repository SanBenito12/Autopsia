# Commands

English · [Español](commands.es.md)

Run them all from your project's folder with `npx github:SanBenito12/Autopsia`. To check another folder, add it at the end: `npx github:SanBenito12/Autopsia view apps/mobile`.

## Every day

| Command | What it does |
|---|---|
| `autopsia` | Checks the current folder, even with no configuration |
| `autopsia view` | Opens the interactive graph in the browser |
| `autopsia watch` | Checks again every time you save a file |
| `autopsia accept` | Accepts today's findings: only new ones will fail |
| `autopsia compare before.json` | Shows what changed since an earlier report |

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

`init` takes `--preset react-native`, `expo`, `web` or `feature-sliced`; without it, it picks one for your project. With `--dry-run` it shows the proposal and writes nothing. It never touches an existing configuration unless you pass `--force`.

`doctor` only checks readiness, not the rules. The console shows up to ten problems; `-o doctor.json` saves them all.

## In CI

| Command | What it does |
|---|---|
| `autopsia ci` | Checks and fails if there are new errors |
| `autopsia verify` | The same plus the project's own types, lint and tests |

`verify` runs the scripts in your `package.json`, so use it only on projects you trust. It skips scripts that rewrite files (`--fix`, `--write`) or never end (`--watch`). If something is missing, such as tests, the result is incomplete rather than passed.

## scan: every option

The short commands are shortcuts for `scan`. When you need to combine options, use it directly:

| Option | What it does |
|---|---|
| `-c, --config <file>` | Another configuration (default `autopsia.config.json`) |
| `--tsconfig <file>` | tsconfig used to resolve aliases |
| `-o, --output <file>` | Saves the full report as JSON |
| `--html [file]` | Creates the graph (default `autopsia-report.html`) |
| `--open` | Opens the graph when it finishes |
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
| `0` | All good. Outside `ci`, also when there are findings |
| `1` | In CI, there are new errors or, with `strict: true`, the analysis is incomplete. In `doctor` and `verify`, something is missing |
| `2` | It could not check: the configuration is missing or invalid, or the path does not exist |
