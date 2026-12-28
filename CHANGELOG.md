# Changelog

## [Unreleased]

### Added
- New faults found: database changes that are never sent because `await` is missing (Prisma and Drizzle), effects that trigger themselves, your own components without the function they require, secrets without a known format and database addresses with a password.
- **Silent failures**, the ones that compile and only show up in use: a condition or a pause without `await`, an error created but never thrown, a validation whose result nobody reads, a button that names its function without calling it, a `.map()` without `return`, a response that is prepared but never sent, a Next redirect stopped by its own `catch`, queries that reach the whole table, changes left out of a transaction, counters stuck at their first value, forms that reload the page, fields nobody can type in, images without a size and Nest services their module does not have.
- **Exposed data**: passwords stored as typed or with a weak hash, passwords and sessions in the logs, sessions that never expire or work after expiring, session cookies the page can read, sessions stored unencrypted on the phone, connections that accept any certificate and error details in a response.
- **Desktop: branches.** See every branch, on your computer and on GitHub, switch to one, review it without touching your folder, check GitHub for news and bring the new commits. It never forces, merges or deletes, and with uncommitted changes it does not move.
- **Desktop: the complete check runs by itself.** Ask for it once in a project and it runs again when you open it or the code changes. The result is kept for the next time. Android builds always wait for you.
- **Desktop: every check opens** to show its first errors, run only that one, copy them for your AI or get the computer ready: install the dependencies or generate the Prisma client.
- **Accept only what you reviewed**: a button in the app, which can be undone and does not run your tests again, or `accept --only src/api.ts:44` in the terminal. Two equal findings in a file are told apart.
- Two Nest modules that import each other without `forwardRef` get their own explanation.
- `ready` and `verify` use the Vitest, Jest or `astro check` you have installed when there is no script for it.
- Navigation is followed through your own helpers, and routes made by a function are linked to the app that mounts them.

### Changed
- **New answer: *Needs review*.** Any possible bug holds back "Ready" until you fix it or say it is fine; before, only security ones did and the rest could go unnoticed. It does not change what fails in `ci`.
- `release` no longer counts as new what your team already reviewed and accepted. Secrets and unfinished controls still count.
- `ready` runs the tests on their own, after types and lint: a busy computer made tests that measure time fail.
- `ready` and `verify` show the first errors and how many there are, instead of the end of the output.
- The desktop app notices what you change outside it, including the branch, when you come back to its window.

### Fixed
- Your code is no longer blamed for what the computer lacks: a Prisma client nobody generated, packages not installed, a database that does not answer, another Node version or a missing package manager. It is reported as *Not checked*, with the command that solves it.
- In `.astro` files, findings in the code block pointed one line too low.
- Queries, CORS settings and commands written over several lines are no longer missed.
- A linter or a test file that does not even start says why: a missing plugin, or packages that pnpm keeps apart and ESLint and Jest cannot find.
- Reading the user is no longer taken for checking the session, and verifying a captcha is no longer taken for validating the body.
- With `node_modules` installed, a package that only another one brings along is reported: pnpm does not let you use it.
- Suggested commands can be pasted as they are, also with a folder that has spaces or a file such as `app/(tabs)/index.tsx`.
- Without `node_modules` installed, a `.finally()` that calls a library is no longer taken for an unhandled promise, nor a path inside `node_modules` for a missing file of yours.
- Fewer false alarms: promises whose error is already handled by whoever passes the function, through props or a context; `.sort()` on a list the function has just built; `src/core` with React components taken for the business layer; missing packages in standalone scripts; and intervals in Node programs.

## [0.9.0] - 2026-12-27

Autopsia now answers one question: is this project ready for production?

### Added
- **One answer, everywhere**: *Ready for production*, *Not ready* or *Not checked*, with the reason and what to fix first. It also says what it cannot see, such as a logic error that no test covers. The terminal, the desktop app, GitHub and the web report say the same.
- **`autopsia ready`** checks the code, types, lint, tests and build, and only says "Ready" if everything passed on that exact commit. The plan and the flows that walk through the app (Maestro or your own script) are added when they exist.
- **`autopsia release`** compares your branch with the one you publish: missing changes, conflicts, new problems, environment variables, migrations and routes that would disappear, with the steps in order. It only reads.
- **Certainty**: each finding is confirmed, probable or a suggestion. Only confirmed ones, and the layers you declared, stop a release.
- **Your stack by name**: recognizes React Native, Expo, Next.js, Astro, NestJS, Hono and other common frameworks and libraries, and shows what you already do well, with the evidence.
- **Astro**: `.astro` files are analyzed, including components without `client:*` and pages that load every island at once.
- **NestJS**: guards, modules, DTOs, global prefix and versions. Reports open routes, unvalidated bodies, controllers nobody registers and hidden routes.
- **Next.js**: server code and variables in the browser, async client components and server actions without a session check.
- **React Native**: lists inside a `ScrollView`, Bluetooth and other permissions, debuggable builds and a missing iOS privacy manifest.
- **Broken flows (`broken-flow`)**: navigating to a screen nobody registers, text outside `<Text>`, packages that are neither declared nor installed, missing native permissions, `process.env` in a mobile app, routes hidden by an earlier one and promises sent in a response.
- **App and backend together (`api-calls`)**: calls to a route your backend does not have, or with the wrong method, also through your own `fetch` or axios helpers. Set `backend` when the API is another project.
- **Unfinished controls (`unfinished`)**: buttons with an empty handler, one that only logs, or no action at all.
- **Before release (`release-ready`)**: development addresses, Android builds signed with the debug key and routes that change data without checking who is calling.
- **`autopsia progress`**: how much of your plan is proven by the code. Reads `autopsia.plan.json` and SpecKit's `specs/*/tasks.md`.
- `security` reports passwords included in a response, and `runtime-safety`, `fetch` responses read without checking `res.ok`.
- `--all` shows every finding and the technical detail.

### Changed
- **Desktop app redesigned**: Summary, Findings, Release, Map and Settings. It keeps your projects at hand, runs the complete check, works with the keyboard and can be zoomed.
- **Pull requests only count what they add**: `ci` compares with the target branch. `setup-ci` detects your branches, package manager and Node version.
- **No architecture required**: without layers, or with layers you have not saved, Autopsia checks bugs, security and cycles, and shows layer problems as suggestions.
- With a rule set to `error`, only confirmed findings fail. Style rules and cycles keep following your configuration.
- Accepting a finding does not hide it from a release: secrets, unfinished controls and debug signing still count in `ready`.
- Race conditions and loading states that never end are also detected in `.then()` chains.

### Fixed
- Many false alarms, checked by hand against real projects. For example, importing only enums, types or errors from `@prisma/client` or `axios` is not data access, and an example token in API documentation is not a secret.
- Running your scripts no longer lets pnpm install packages on its own, and missing dependencies are reported as missing instead of as a failure of your code.
- The configuration Autopsia writes follows your project's formatter (Biome or Prettier), so saving it does not break your lint.
- Vite imports such as `./task?worker` are followed to their file instead of being reported as unread code.
- Your stack is recognized in every folder declared in `pnpm-workspace.yaml` or `workspaces`.
- A `<button type="button">` without `onClick` is reported even inside a form.
- A call to a route that does not exist is no longer described as a wrong method, and the suggestion is the route that differs in one word.
- Tests that cannot run because an environment variable is missing on your computer are *Not checked*, and the variable is named.
- When your linter only complains about files written by Autopsia, `ready` says so.
- The desktop app's menu follows the language you choose.
- `progress` understands file paths in parentheses and ignores generated files and files of another project.
- `--fix` scripts, test commands that pass without tests and files that could not be read no longer count as evidence.

### Upgrade notes
- `broken-flow` and `api-calls` default to `error`: a CI that passed may fail. Review the findings, then use `autopsia accept` for existing debt or set the level in `rules`.
- In CI, use `fetch-depth: 0` in the checkout step so pull requests can be compared with their target branch. Running `setup-ci` in a project without the workflow already writes it.
- `unfinished` and `release-ready` are warnings: they do not fail `ci` by themselves, but count toward `--max-warnings`.

## [0.8.0] - 2026-12-27

### Added
- **Shorter name**: the command is now `autopsia`. The npm package will use the same name; until it is published, use the GitHub command below. `autopsia-rn` keeps working.
- **Runs straight from GitHub** with `npx github:SanBenito12/Autopsia`, the command shown in the docs until `autopsia` is on npm.
- **Short commands**: `autopsia` checks the folder even without a configuration and offers to save one. `watch`, `accept`, `compare` and `ci` replace the longest `scan` options, which still work. A mistyped command suggests the closest one.
- **Backends**: `init --preset backend`, detected automatically with Hono, Express, NestJS, Fastify and others, by folders, modules or loose files. Database libraries such as `pg`, Prisma, Mongoose or TypeORM count as data access.
- **Route contracts (`contracts`)**: declare what every Hono or Express route must fulfil, such as validating its body or going through your session middleware. Autopsia follows routers, prefixes and middleware order across files.
- **Tests that prove nothing (`test-quality`)**: tests without checks, checks that are always true, mocked subjects, swallowed failures, `.skip` and `.only`. `verify` no longer counts those tests as evidence.
- **Are your tests useful? (`autopsia tests`)**: breaks your code in a temporary copy, one change at a time, and lists the changes your tests do not notice. It only runs related tests with Vitest and Jest, and refuses to run against a remote database.
- **Server security** in `security`: SQL and commands built from text, open CORS with credentials, secrets written in the code, unverified JWTs, and redirects, requests or files chosen by the user.
- **Feature-Sliced Design**: `init --preset feature-sliced`, detected automatically, and `features.isolated` to keep slices from using each other.
- **Unused exports (`unused-export`)** and **derived state** in effects (reported under `render-bottleneck`), both as warnings.
- **SARIF output** (`--format sarif`) for GitHub's Security tab.
- **Web guide** with search, in English and Spanish, and `llms.txt` for AI assistants.
- Desktop app for Linux (AppImage).
- **Clean code rule (`clean-code`)**: cognitive complexity, function and file size, nesting, parameter count, explicit `any`, TypeScript suppressions and copied functions, with configurable `limits` and a Clean Code verdict in the report.
- **Bug, hook and security rules (`bug-risk`, `react-hooks`, `security`)**: unhandled promises, async iterators, missing keys, mutated state, conditional hooks, endless effects, unsanitized HTML, browser-stored tokens, public secrets and more.
- **Domain purity rule (`domain-purity`)**: runtime globals, JSX and outer-layer types inside the domain.
- **Web and JavaScript support**: `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts` and `.cts` files, platform detected from the closest `package.json` (or set with `platform`), and `init --preset web`, used automatically for web projects. `.vue`, `.svelte` and `.astro` files are reported as not analyzed.
- **`autopsia verify`**: one verdict from the scan plus the project's own type check, lint and tests. Missing evidence is reported as incomplete.
- `scan --max-warnings <n>` and a working `scan --format json`.
- Autopsia audits itself: `npm run scan:self` checks the CLI and the desktop app against `autopsia.config.json` in CI, with no exceptions or baseline.

### Changed
- New logo in the website, the desktop app, the HTML report and the README.
- The HTML report and the desktop app share the website's style. The graph no longer overlaps file names.
- The terminal uses the system's language. In CI and when the output is piped it stays in English unless you pass `--lang`.
- `watch` and `view --watch` reuse the previous analysis, so they answer faster after each change.
- The engine is split into domain, application, infrastructure and presentation layers connected in `src/api.ts`. Rules, messages, report formats and baselines are unchanged.
- Scans of large projects are faster: each file's syntax tree is walked once and shared by all checks.
- The engine uses ts-morph 29 with TypeScript 6.0 (previously 5.5), which scans large projects about 40% faster and understands newer `tsconfig.json` options. Findings are unchanged.
- Autopsia itself is type-checked and compiled with TypeScript 7.

### Fixed
- **Fewer false alarms in real React Native apps**, checked against Rocket.Chat, Bluesky and the Obytes template:
  - `memory-leak` accepts React Navigation's `navigation.addListener`, emitters that return the listener, lists of timers, abort signals and conditional subscriptions. A one-shot `setTimeout` outside an effect is no longer a leak.
  - Race conditions are only reported in effects that can run again, not with `[]`.
  - `!!items.length && …` and placeholders such as `Array(10).fill(0).map(…)` are accepted.
  - Stories, `e2e` and hidden folders are not analyzed.
- Imports of `dist/` or another build folder are no longer reported as broken in a project that has not been built yet.
- On Windows, `verify` now also stops the processes started by a script that exceeds the time limit.
- `app/` is treated as routes only with Expo Router. Otherwise it is read as the source folder, as in many React Native apps.
- `init` requires `index.ts` in features only if the project already uses it, and lets screens use services when there is no domain layer.
- JavaScript projects were reported as clean without being analyzed.
- `runtime-safety` missed loading states named `setLoading`, and treated `JSON.parse` inside a `catch` as protected.
- React Native advice was reported in web projects.
- `@/` imports without `paths` in `tsconfig.json` were treated as npm packages.
- GitHub annotations did not escape special characters.
- Changing the line count of an oversized component no longer invalidates its baseline entry.
- Long reports were cut off when the output was piped and the command exited with an error code.
- A missing path in `doctor`, and invalid JSON in a report, baseline or `package.json`, now say which file is wrong.
- In projects without `tsconfig.json`, unhandled promises from Node and other ambient types were only found when Autopsia ran from the project folder.
- A truncated HTML report shows the error instead of a blank page.
- Desktop: a failed scan no longer leaves the window loading forever, failed actions show an error, and code previews can no longer read sibling folders of the project.

### Upgrade notes
- `domain-purity`, `react-hooks` and `security` default to `error`, `direct-data-access` now includes browser storage, and JavaScript files count. A CI that passed may fail. Review the findings, then use `autopsia accept` for existing debt or set the level in `rules`.
- `test-quality`, `unused-export` and derived state are warnings: they do not fail CI by themselves, but they count toward `--max-warnings`. Run `autopsia accept` or set `"unused-export": "off"` if you need more time.

## [0.6.0] - 2026-10-16

### Added
- **Feature Boundaries Rule (`feature-boundaries`)**: Enforce module boundaries and protect feature Public APIs (`index.ts`, including platform-suffixed entrypoints), with optional `allowedCrossImports`.
- **Interactive Viewer 2.0 (`autopsia view`)**: Dedicated command to scan and open the offline D3 dependency graph with clickable terminal URLs, real-time file search, layer filter, "violations only" toggle, zoom reset, and red violation edges for `feature-boundaries`.
- **Doctor Diagnostics (`autopsia doctor`)**: Bilingual readiness diagnostics (`en` / `es`) with schema-versioned JSON output (`--output`) covering unclassified files, ambiguous layer matches, unresolved internal imports, and `tsconfig` loading errors.
- **Zero-Friction CI Setup (`autopsia setup-ci`)**: Generate a turnkey `.github/workflows/autopsia.yml` workflow with native GitHub Pull Request inline annotations (`--format github`) and Step Summary reports.
- **Live Watch Mode (`autopsia scan --watch` / `autopsia view --watch`)**: Sub-second debounced file watcher for instant feedback during development.
- **Smart Project & Package Detection (`autopsia init`)**:
  - Auto-detect installed React Native data/storage/network libraries from `package.json` (`react-native-mmkv`, `expo-sqlite`, `expo-secure-store`, `@react-native-firebase/*`, `firebase`, `@apollo/client`, `drizzle-orm`, `@nozbe/watermelondb`, `realm`, `ky`, `@trpc/client`, `aws-amplify`).
  - Auto-detect `features/*` and `modules/*` directories and configure `feature-boundaries`.
  - Add `--preset react-native`, `--preset expo` (with automatic Expo Router `app/` detection), and write-free `--dry-run` mode, plus exact per-layer `files` paths.
- **Bilingual Guides**: Add recipes for Expo Router and Feature Architecture in English and Spanish.

### Changed & Improved
- **React Native Platform Suffix Resolution**: Automatically resolve `.ios`, `.android`, `.native`, and `.web` module suffixes when `moduleSuffixes` is not explicitly set in `tsconfig.json`, preventing false `unresolved-import` issues in strict mode.
- **Semantic Type-Only Exclusion**: Exclude ordinary imports and named re-exports proven by TypeScript to reference only types (interfaces, type aliases) across all rules including `feature-boundaries`, while conservatively preserving runtime and uncertain edges.
- **Strict `tsconfig` Validation**: Detect broken `tsconfig.json` files or `extends` chains; strict CI fails rather than silently ignoring broken TypeScript configs.
- **Compatibility**: Preserve baseline v1 and canonical JSON identity.


## [0.5.0] - 2026-09-23

### Added

- English and Spanish CLI/help/diagnostics and offline HTML reports via `--lang en|es`, before or after the subcommand. Invalid languages show help and exit 2.
- Optional structured diagnostic metadata for presentation without interpreting legacy strings.
- English guides with preserved Spanish editions, bilingual landing, MIT license, and a reproducible public-fixture before/after demo.
- Compatibility tests against an actual report generated by the published 0.4 package, plus language parity and offline-viewer checks.

### Changed

- English is now the default presentation language. Use `--lang es` for Spanish.
- README and website focus on incremental adoption: baseline, new-error CI checks and offline reports. Claims now explicitly describe configured dependency rules and scanner limits.
- Responsive report layout for narrow screens.

### Compatibility

- JSON `message`/`detail` fields remain canonical Spanish; version-1 baselines and 0.4 comparisons keep their identities. Optional `diagnostic` metadata is additive.
- Old reports without metadata display their original text. Rules, severities and CI decisions are unchanged.
- Type-only imports remain excluded from dependency rules; global `fetch()` detection is not included.


## [0.4.0] - 2026-09-22

### Added

- `scan --compare <reporte.json>` muestra deuda nueva, resuelta y persistente, incluyendo baseline, y cambios de cobertura; exporta el resultado en `comparison` del JSON.
- `init` detecta capas en `src/features/*/` y muestra ejemplos de archivos sin clasificar cuando la cobertura es baja.
- CI en Linux, Windows y macOS con Node 22/24, comprobación del runtime mínimo Node 18 y prueba de instalación del paquete generado.
- Visor HTML sin conexión: D3 y su licencia se incluyen en el paquete; el reporte ya no depende de un CDN.

### Fixed

- Excepciones y líneas de evidencia por ocurrencia: ignorar un import no silencia otros imports al mismo módulo. Se respetan comentarios anteriores a imports multilínea.
- Baseline con conteo de ocurrencias: las repeticiones adicionales son deuda nueva sin invalidar entradas por cambios de línea. Formato v1 compatible.
- Los imports calculados no analizables y los proyectos sin archivos impiden declarar completo el análisis y fallan CI con `strict: true`.
- Soporte de templates literales sin interpolación en `import()` y `require()`.
- Validación de tipos y elementos de configuración antes del scan.
- Actualización de dependencias compatibles para resolver los avisos de seguridad detectados.

### Migration

- Los scans estrictos antes aprobados pueden fallar si estaban vacíos, contenían dependencias calculadas o nuevas repeticiones de deuda tolerada. Revisar esos casos antes de actualizar CI.
- `--compare` no cambia el criterio de fallo de CI. Requiere reportes del mismo proyecto y configuración para interpretar el cambio de deuda.
- Node >=18 se conserva para ejecutar la CLI; desarrollo y tests usan Node 22/24.

## [0.3.1] - 2026-07-21

Patch de claridad basado en scans reales de proyectos layer-first y feature-first.

### Changed

- El reporte muestra porcentaje de cobertura arquitectónica y diferencia entre `ANÁLISIS COMPLETO`, `ANÁLISIS INCOMPLETO` y `CONFIGURACIÓN INSUFICIENTE`; solo declara la arquitectura verificada cuando además no hay violaciones.
- Los problemas de cobertura se agrupan por archivos sin capa, imports sin resolver, capas ambiguas y errores de configuración.
- Las capas con cero archivos muestran `N/A` en terminal y HTML, en vez de un engañoso `100%`.
- El visor HTML muestra cobertura y ya no declara sana una arquitectura con análisis incompleto.
- `autopsia init` mide la cobertura del config generado y advierte cuando clasifica menos del 80% del proyecto.
- Los tests colocados junto al código (`*.test.*`, `*.spec.*`) se ignoran por defecto, igual que `__tests__` y `__mocks__`.

## [0.3.0] - 2026-07-21

Versión enfocada en confianza: Autopsia ahora distingue entre una arquitectura verificada y un análisis que dejó archivos o dependencias sin comprobar.

### Added

- Add strict architecture verification with analysis coverage.
- Detect re-exports, CommonJS `require()`, and dynamic `import()` dependencies.
- Report exact source lines for import-based violations.
- Validate unknown layers, duplicated layers, invalid rule levels, and unknown rules.
- Treat unresolved internal imports and ambiguous/unclassified files as incomplete analysis.
- Generate new configurations with `strict: true`.

Todos los cambios notables de este proyecto se documentan en este archivo.

El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el versionado sigue [SemVer](https://semver.org/lang/es/).

## [0.2.1] - 2026-07-17

Patch release nacido de probar la herramienta en un proyecto real ajeno. Sin breaking changes: solo defaults de `init`/CLI y documentación; el comportamiento de las reglas de análisis no cambia.

### Fixed

- `scan` ahora usa el directorio actual por default: `npx autopsia-rn scan` equivale a `scan .` (mismo criterio que `init`).
- `autopsia init` genera `infrastructure` con `allowedDependencies: ["domain"]` en vez de `[]`. Las dependencias apuntan hacia adentro: un `RepositoryImpl` en infrastructure importa interfaces y errores del domain, y el default anterior marcaba cada implementación de un contrato como violación (falsos positivos masivos). Los configs ya generados no se tocan — ajusta el campo a mano si te afecta.

### Added

- `docs/rules.md`: sección "Casos frecuentes: logging y utilidades transversales" en `dependency-direction` — las tres salidas válidas cuando presentation necesita el logger de infrastructure (interfaz en domain + inyección, hook `useLogger`, o `autopsia-ignore` documentado).

## [0.2.0] - 2026-07-17

Versión enfocada en adopción: que un proyecto legacy pueda instalar Autopsia en 2 minutos sin que le griten 25 errores que no puede arreglar hoy.

### Added

- **Baseline para proyectos legacy**: `scan --update-baseline` guarda las violaciones actuales en `autopsia-baseline.json` (formato estable sin números de línea, rutas POSIX). En scans posteriores las violaciones registradas se reportan en gris como toleradas y no fallan `--ci`; solo las nuevas cuentan. Resumen `X nuevas · Y toleradas`. Flag `--no-baseline` para ignorarlo puntualmente.
- **Comentarios de escape**: `// autopsia-ignore-next-line <regla> [-- razón]` suprime esa violación en la línea siguiente; `// autopsia-ignore-file <regla>` en todo el archivo. Sin nombre de regla se suprimen todas (documentado como mala práctica). Las suprimidas solo se muestran como conteo.
- **Severidad configurable por regla**: sección opcional `"rules"` en el config con niveles `"error"` (default, falla `--ci`), `"warning"` (amarillo, no falla) y `"off"` (no corre). `autopsia init` genera la sección con los defaults explícitos.
- **DX del visor**: `--html` sin valor genera `autopsia-report.html`; nuevo flag `--open` abre el visor con el comando del SO (open / xdg-open / start, sin dependencias). Los scans sin `--html` imprimen un tip de una línea.
- **Documentación para gente nueva**: README reescrito en inglés (`README.md`) y español (`README.es.md`) con Quick Start de 3 comandos y el baseline como primer bloque; guía completa en `docs/` (getting-started con intro a Clean Architecture, rules con ejemplo malo/bueno por regla, configuration, ci); `docs/index.html` convertido en landing.
- **CLI**: ejemplos en `--help` de `scan` e `init`; si no hay config, el error dice exactamente qué correr (`npx autopsia-rn init`).

### Changed

- `autopsia init` ahora incluye la sección `"rules"` en el config generado y explica los niveles en consola.
- El reporte JSON (`-o`) incluye los campos opcionales `tolerated` y `suppressedCount` cuando aplican.

## [0.1.0] - 2026-07-16

Versión inicial, publicada en npm como [`autopsia-rn`](https://www.npmjs.com/package/autopsia-rn).

### Added

- Grafo de dependencias vía AST (ts-morph) con resolución de barrels (`index.ts`) y exclusión de imports `import type`.
- 4 reglas: `dependency-direction`, `direct-data-access`, `forbidden-external`, `circular-deps` (DFS con detección de back-edges).
- `autopsia init`: generador de config detectando la estructura del proyecto bajo `src/`.
- Reporte de terminal con salud por capa, violaciones agrupadas por regla y top de archivos problemáticos; reporte JSON con `-o`.
- Visor HTML interactivo del grafo (`--html`): d3 force-directed, un color por capa, aristas rojas para violaciones.
- Path aliases del tsconfig (`@/*`) resueltos en el grafo (`--tsconfig`).
- Modo CI (`--ci`): exit code 1 si hay violaciones de severidad error.
- Suite de tests (Vitest) y CI en GitHub Actions.

[0.9.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.9.0
[0.8.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.8.0
[0.4.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.4.0
[0.3.1]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.3.1
[0.3.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.3.0
[0.2.1]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.2.1
[0.2.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.2.0
[0.1.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.1.0

[0.5.0]: https://github.com/SanBenito12/Autopsia/releases/tag/v0.5.0
