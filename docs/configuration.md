# Configuration

English · [Español](configuration.es.md)

`autopsia.config.json` lives in the scanned project root. `npx github:SanBenito12/Autopsia init` creates it with the layers it detects; this page explains each field for when you want to adjust it.

```json
{
  "layers": [
    { "name": "presentation", "patterns": ["src/presentation/*"], "allowedDependencies": ["domain"] },
    { "name": "domain", "patterns": ["src/domain/*"], "allowedDependencies": [], "forbiddenExternal": ["react", "react-native", "axios", "@supabase"] },
    { "name": "data", "patterns": ["src/data/*"], "allowedDependencies": ["domain", "infrastructure"] },
    { "name": "infrastructure", "patterns": ["src/infrastructure/*"], "allowedDependencies": ["domain"] }
  ],
  "dataAccessModules": ["axios", "@supabase/supabase-js", "@react-native-async-storage/async-storage"],
  "noDirectDataAccessIn": ["presentation"],
  "strict": true,
  "ignore": ["src/legacy"],
  "rules": {
    "dependency-direction": "error",
    "direct-data-access": "error",
    "forbidden-external": "error",
    "circular-deps": "error"
  }
}
```

## Layers

| Field | Behavior |
|---|---|
| `name` | Unique layer name used in reports and dependency restrictions. |
| `patterns` | Case-insensitive path patterns. `*` matches any characters including subdirectories. Without `*`, matching uses a substring. |
| `allowedDependencies` | Allowed target layers. `[]` forbids other-layer dependencies. Omission means unrestricted. Same-layer imports remain allowed. |
| `forbiddenExternal` | Forbidden package names or package prefixes: `@supabase` matches `@supabase/supabase-js`. |

The first matching layer classifies a file, but multiple matches are reported as ambiguous and fail strict CI. Resolve overlaps instead of relying on ordering. Unclassified files are not checked against layer rules and reduce analysis coverage.

Default directions: `presentation → domain`, `data → domain + infrastructure`, `infrastructure → domain`, and no outward dependencies from `domain`. Infrastructure may implement domain contracts. Configure composition roots and shared utilities explicitly for your own project.

`init` recognizes typical folders directly under `src/` and one feature level under `src/features/`. It reports up to five unclassified examples when coverage is below 80%. It does not infer inter-feature boundaries or monorepo policies.

Custom patterns can match `app/*`, `src/components/*`, or `packages/domain/*`; these require manual configuration when initialization does not recognize them.

## Strict analysis

Generated configs use `strict: true`. In CI it requires a non-empty scan, exactly one layer per included file, resolved internal dependencies and valid configuration. Computed `import(variable)` and `require(variable)` prevent complete analysis. String literals and templates without interpolation are supported.

With strict mode disabled, coverage issues are reported but do not independently fail CI. Invalid configuration is still rejected. Type-only dependencies are recorded for analysis but excluded from dependency rules.

## Data modules, ignores and severity

`dataAccessModules` lists external packages considered data/network access. `noDirectDataAccessIn` lists layers where importing those packages, or using globals such as `fetch` and `localStorage`, is forbidden. Add the clients your project actually uses.

`ignore` adds paths to exclusions. Built-in exclusions include `node_modules`, `dist`, `build`, `coverage`, `e2e`, `__tests__`, `__mocks__`, hidden folders (`.git`, `.storybook`…), `*.stories.*`, and colocated `*.test.*` / `*.spec.*` files. Excluded files are outside the coverage denominator.

Each rule accepts `error` (fails CI for new [confirmed](rules.md#how-certain-each-finding-is) violations; doubtful ones stay as warnings), `warning` (reported without failing), or `off` (not evaluated). When omitted, `dependency-direction`, `direct-data-access`, `forbidden-external`, `circular-deps`, `feature-boundaries`, `domain-purity`, `react-hooks`, `security`, `contracts`, `broken-flow` and `api-calls` default to `error`; the others default to `warning`. Configuration lists must contain non-empty strings; `strict` must be boolean and `rules` an object.

## Platform and limits

Both are optional. These are the default limits:

```json
"platform": "web",
"limits": {
  "componentLines": 250,
  "hookLines": 150,
  "functionLines": 60,
  "fileLines": 500,
  "cognitiveComplexity": 15,
  "nestingDepth": 4,
  "parameters": 4
}
```

`platform` accepts `react-native`, `web` or `node`. When omitted, each file uses the closest `package.json`, so set it only when detection is wrong. Unknown limits and values that are not positive integers are rejected.

In a TypeScript project, JavaScript files are analyzed only when they belong to a layer; the rest are reported without reducing coverage. In a project without TypeScript, all JavaScript counts. Tool configuration such as `eslint.config.js` and generated folders such as `.next` are skipped.

## Baseline and comparisons

`autopsia-baseline.json` is separate from the configuration. `accept` records the current findings in it; commit and review it. `--no-baseline` ignores it for one check.

`compare before.json` reports new, resolved and persistent occurrences, including tolerated debt, plus classified-file coverage changes. It does not alter CI decisions or update the baseline. Compare the same project and configuration; changing rules or patterns also changes results. Reports without coverage metadata show `N/A`.

## Features

Isolates independent folders such as `src/features/cart` and `src/features/login`:

```json
"features": {
  "patterns": ["src/features/*"],
  "enforcePublicApi": true,
  "allowedCrossImports": { "checkout": ["auth"] },
  "isolated": false
}
```

| Field | Behavior |
|---|---|
| `patterns` | Where the features live |
| `enforcePublicApi` | From outside, only their `index.ts` can be imported (on by default; `init` turns it off if your features have no `index.ts` yet) |
| `allowedCrossImports` | Which features each one may use. Features not listed have no limit |
| `isolated` | No feature may use another one in the same folder. This is the [Feature-Sliced Design](recipes/feature-sliced.md) rule |

## `backend`

Folder of your API when it lives in another project. With it, the [`api-calls`](rules.md#api-calls) rule checks that the app only calls routes that exist, and `autopsia progress` checks that code too:

```json
"backend": "../my-api"
```

The path is relative to the folder you scan. A monorepo scanned as a whole does not need it.

## `release`

Branches compared by [`autopsia release`](publish.md#release). Only needed if it does not guess them by name:

```json
"release": { "from": "development", "to": "staging" }
```

## Contracts

Sentences that all your Hono or Express routes must fulfil. The [`contracts`](rules.md#contracts) rule checks them:

```json
"contracts": [
  { "name": "Every route validates what it receives", "validates": ["body", "query"] },
  { "name": "Only signed-in users get in", "routes": ["/api/*"], "except": ["/api/login"], "uses": ["requireAuth"] }
]
```

| Field | Behavior |
|---|---|
| `name` | The sentence you will see when a route breaks it |
| `routes` | Which routes it applies to, with their full prefix. Without it, all of them. `/api/*` includes `/api` |
| `except` | Routes left out |
| `validates` | Data that must go through a schema: `body`, `query` or `params` |
| `uses` | Names of the middleware the request must go through |

Each contract needs `validates` or `uses`. If it matches no route, Autopsia warns you: a contract that reaches nobody protects nothing.

## Presets and exact paths

`init --preset react-native --dry-run` previews the proposal without writing; omit `--dry-run` to create it. The presets are `react-native`, `expo`, `web`, [`backend`](recipes/hono.md) and [`feature-sliced`](recipes/feature-sliced.md). Without `--preset`, `init` picks one from the project's structure and `package.json`. No mode overwrites without `--force`.

The `web` preset recognizes `src/`, a Next project without `src/`, and Remix's `app/`. If a `domain` layer exists it keeps the layers below. Otherwise it proposes one layer per usual folder:

| Layer | allowedDependencies |
|---|---|
| pages | features, components, hooks, application, services, domain, shared |
| features | components, hooks, application, services, domain, shared |
| components | hooks, domain, shared |
| hooks | application, services, domain, shared |
| application | domain |
| services | domain, shared |
| domain, shared | [] |
| composition (`app`, `routes`, `App.tsx`, `main.tsx`, `*.config.ts`…) | All other detected layers |

The `backend` preset is picked automatically with Hono, Express, Fastify, Koa, NestJS and others. It recognizes folders (`src/services`), modules (`users.service.ts`) and loose files (`src/db.ts`):

| Layer | allowedDependencies |
|---|---|
| routes (`controllers`, `handlers`…) | middleware, services, schemas, domain, shared |
| jobs, middleware | services, schemas, domain, shared |
| services | repositories, database, schemas, domain, shared |
| repositories | database, schemas, domain, shared |
| schemas | database, domain, shared |
| database (`db`, `models`…) | domain, shared |
| domain, shared | [] |
| composition (`index.ts`, `app.ts`, `server.ts`…) | All other detected layers |

Without `services`, routes may use `repositories` or, if there are none either, `database`.

The `react-native` preset, and `web` or `backend` when there is a `domain` layer, use these directions:

| Layer | allowedDependencies |
|---|---|
| presentation | application, domain |
| application | domain |
| data | infrastructure, domain |
| infrastructure | domain |
| domain | [] |
| composition | All other detected layers |

Only present target layers are included. The preset adds `src/application`, `src/features/*/application`, `src/app`, `src/di` and the root `App.tsx`. Under `src/shared` and `src/features/*/shared`, only `presentation`, `application`, `domain`, `data` and `infrastructure` subfolders are recognized. Ambiguous folders such as `utils`, `context`, `store` and `config` remain pending; inter-feature boundaries are not inferred.

```json
{ "name": "composition", "files": ["App.tsx"], "patterns": ["src/app/*", "src/di/*"], "allowedDependencies": ["presentation", "domain"] }
```

`files` is optional: exact paths relative to the root, case-sensitive and using `/`. Absolute paths, wildcards, empty segments, `.` and `..` are rejected. A layer needs at least one entry in `patterns` or `files`; both can be combined. `files: ["App.tsx"]` does not match `src/App.tsx`. Matches across different layers remain ambiguous, whether exact or pattern-based.

## `doctor` report as JSON

`npx github:SanBenito12/Autopsia doctor -o doctor.json` stores `schemaVersion`, `status` (`ready`, `incomplete` or `error`), the configuration paths, `coverage`, `detected` and `issues`. Each issue has a code, a message, a recommendation and its location. Ambiguous layers include the patterns that match.
