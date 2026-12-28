# Rules

English · [Español](rules.es.md)

Autopsia checks architecture, bug, security and clean-code rules. Configure each as `error`, `warning` or `off`. Type-only imports are excluded from dependency rules, except in [`domain-purity`](#domain-purity), because types also create design coupling. Re-exports form graph edges and are checked too.

## How certain each finding is

Not every warning weighs the same, so each one carries its certainty:

| Certainty | Example | Effect |
|---|---|---|
| Confirmed | A button with no action, a hook after a `return` | Stops the release |
| Probable | A `fetch` that does not check `res.ok` | Holds back "Ready" until you fix it or [accept it](publish.md#what-stops-a-release) |
| Suggestion | A function that is too long | Can wait |

Even with a rule set to `"error"`, only confirmed findings fail: doubtful ones become warnings. The exceptions are style rules, such as `clean-code` or `component-size`, and cycles once you declared layers: there your configuration decides.

## dependency-direction

Detects imports to another layer outside `allowedDependencies`.

```ts
// Bad: src/presentation/screens/HomeScreen.tsx
import { EventRepository } from '../../data/repositories/EventRepository';

// Better: depend on a domain use case, supplied by the composition root
import { GetEventsUseCase } from '../../domain/usecases/GetEventsUseCase';
export function loadEvents(getEvents: GetEventsUseCase) {
  return getEvents.execute();
}
```

Keeping data implementations out of UI code reduces how many screens must change when a backend changes. Configure your composition root separately so it can wire implementations to contracts.

For logging or other shared services, define a domain contract and inject its implementation. A presentation hook may consume an injected logger from React Context. A temporary direct dependency can instead use a documented exception:

```ts
// autopsia-ignore-next-line dependency-direction -- migrating logger injection, ARQ-12
import { logger } from '../../infrastructure/logger';
```

## direct-data-access

Detects imports of `dataAccessModules`, and direct use of `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `sessionStorage` or `indexedDB`, in layers listed in `noDirectDataAccessIn`. Importing only enums, types or errors does not count: `TaskStatus` from `@prisma/client` or `isAxiosError` request nothing.

```ts
// Bad in presentation: this import is the evidence
import axios from 'axios';
export const load = () => axios.get('/events');

// Better in data: UI receives a domain use case instead
import axios from 'axios';
export class EventRepository {
  async getAll() { return (await axios.get('/events')).data; }
}
```

A repository provides one place for retries, response mapping and networking changes. Modules missing from `dataAccessModules` are not detected.

An internal diagnostic screen can document an intentional exception:

```ts
// autopsia-ignore-next-line direct-data-access -- internal health-check screen
import axios from 'axios';
```

## forbidden-external

Detects external modules listed in a layer's `forbiddenExternal` configuration.

```ts
// Bad in domain
import axios from 'axios';

// Better: domain defines a contract; data supplies the implementation
export interface HealthCheck { ping(): Promise<boolean>; }
export class CheckHealth {
  constructor(private health: HealthCheck) {}
  execute() { return this.health.ping(); }
}
```

This helps keep domain behavior independent of frameworks and data clients. If a utility is permanently allowed, remove it from the forbidden list. For a temporary exception:

```ts
// autopsia-ignore-next-line forbidden-external -- wrapping date utility in follow-up
import { addDays } from 'date-fns';
```

The example only triggers if `date-fns` is configured as forbidden.

## circular-deps

Detects import cycles, including chains longer than two files.

```ts
// Bad: helperA.ts
import { b } from './helperB';
export const a = () => b() + 1;
// helperB.ts
import { a } from './helperA';
export const b = () => a() - 1;
```

Move shared behavior into a third module that neither imports its consumers nor closes another cycle. Cycles can cause initialization-order problems and make modules harder to isolate. To tolerate a known cycle temporarily, annotate one of its import edges:

```ts
// autopsia-ignore-next-line circular-deps -- legacy serializer cycle, ARQ-30
import { serialize } from './serializers';
```

## feature-boundaries

Enforces modular feature boundaries and protects Public API contracts.
Files belonging to another feature (or outside features) cannot import private internal modules; they must import through the target feature's public entry point (`index.ts` or `public.ts`).

```ts
// Bad: accessing private internals across feature boundaries
// src/features/checkout/screens/CheckoutScreen.tsx
import { internalTokenHelper } from '../../auth/internal/token';

// Good: importing via public API contract
// src/features/checkout/screens/CheckoutScreen.tsx
import { useAuth, AuthToken } from '../../auth';
```

Optional `allowedCrossImports` restricts which features can depend on each other:

```json
{
  "features": {
    "patterns": ["src/features/*", "features/*"],
    "enforcePublicApi": true,
    "allowedCrossImports": {
      "checkout": ["auth", "catalog"],
      "auth": []
    }
  }
}
```

With `"isolated": true`, a feature cannot use another one in the same folder either, not even through its `index.ts`. This is the slice rule from [Feature-Sliced Design](recipes/feature-sliced.md).

## domain-purity

Default: `error`. Applies to layers named `domain`, `core`, `entities`, `model` or `business`. The Dependency Rule says inner code must not know anything about the outside, including its data formats. This rule covers what imports alone do not show:

- runtime globals such as `fetch`, `localStorage`, `window` or `document`, and JSX;
- type-only imports from a layer outside `allowedDependencies`.

```ts
// Bad: src/domain/usecases/getUser.ts
import type { UserRow } from '../../data/schema';
export const getUser = (id: string): Promise<UserRow> => fetch(`/users/${id}`).then((r) => r.json());

// Better: the domain declares the contract and an outer layer implements it
export interface User { id: string; name: string }
export interface UserRepository { byId(id: string): Promise<User> }
export const getUser = (id: string, users: UserRepository) => users.byId(id);
```

## react-hooks

Default: `error`. React identifies hooks by call order, so these patterns break the app:

- a hook inside a condition, loop or callback, or after an early `return`;
- `useEffect` without a dependency array that sets state, which renders forever;
- an effect that always changes the same state that triggers it: `useEffect(() => { setCount(count + 1); }, [count])`.

```tsx
// Bad
if (!user) return null;
const [open, setOpen] = useState(false);

// Better: hooks first
const [open, setOpen] = useState(false);
if (!user) return null;
```

It also reports:

- A `setInterval` or a subscription that uses the first value of a state: `setInterval(() => setTotal(total + 1))` with `[]`.
- A state read in `useCallback` or `useMemo` that is missing from its dependencies.
- A state changed while rendering, outside an event or an effect.

In `useEffect` it does not check that the dependency array is complete. Keep `eslint-plugin-react-hooks` for that.

## bug-risk

Default: `warning`. Code that compiles and usually fails at runtime:

| Pattern | What happens |
|---|---|
| Promise without `await`, `.catch()` or `void` | The failure is never noticed |
| `list.forEach(async …)`, also `filter`, `some`, `every`, `find` and `sort` | Nothing waits for the promises; in `filter` they are always truthy |
| `new Promise(async …)` | Errors are lost and the promise never settles |
| JSX in `.map()` without `key`, or `key={index}` on a changing list | Rows exchange their state |
| `{items.length && <List />}` | Renders `0`; in React Native, outside `<Text>`, it crashes |
| `items.push(x); setItems(items)` | React does not see the change |
| `prisma.user.update(…)` or `db.insert(…).values(…)` without `await` | Prisma and Drizzle never send the query: the change does not happen |
| `if (status = 'ok')` | Assigns instead of comparing |
| `if (canEdit(id))` when the function is asynchronous and `await` is missing | The condition is always true |
| `wait(500);` without `await` | There is no pause at all |
| `list.map((x) => { … })` with braces and no `return` | The list comes out empty |
| `prices.sort()` with numbers | Sorts them as text: 100 before 20 |
| `new NotFoundException(…)` without `throw` | The error is created and thrown away |
| `await [load(), save()]` | Waits for none of them: `Promise.all` is missing |
| `if (!schema.safeParse(data))` without `.success` | Accepts any data |
| `for (…; i <= list.length; …)` | Reads a position that does not exist |
| `try { return save(); } catch` without `await` | That `catch` never sees the error |
| `c.json(…)`, `NextResponse.json(…)` or `Astro.redirect(…)` without `return` | The response is not sent |
| Next's `redirect()` inside a `try` | The `catch` stops it and nobody changes page |
| `deleteMany()`, `db.update(…).set(…)` or `DELETE FROM` without a filter | Reaches the whole table. If you mean it, say so in the function name: `resetDatabase` |
| `prisma.…` inside `prisma.$transaction(async (tx) => …)` | That change is not undone if something fails |
| A component created inside another, or `key={Math.random()}` | What was typed and the focus are lost |

Floating promises are only reported for functions the analysis can follow. For full coverage, enable `@typescript-eslint/no-floating-promises`.

## security

Default: `error`.

| Pattern | Safer option |
|---|---|
| `dangerouslySetInnerHTML`, `innerHTML`, `insertAdjacentHTML` or `document.write` with unsanitized values | Plain text, or DOMPurify |
| `eval`, `new Function`, `setTimeout('code')` | A function or an operations map |
| Tokens or passwords in `localStorage` / `sessionStorage` | An `HttpOnly`, `Secure`, `SameSite` cookie |
| Secrets in public variables (`VITE_`, `NEXT_PUBLIC_`, `EXPO_PUBLIC_`…) | Read them only on the server |
| `postMessage(data, '*')` | The exact target origin |
| Tokens, passwords or session values built with `Math.random()` | `crypto.randomUUID()` |
| SQL queries with values inside the text | Parameters (`?`, `$1`) or the `` sql`…` `` template |
| `exec()` with values inside the command | `execFile` or `spawn` with a list |
| `cors()` with any origin and `credentials: true` | The exact list of origins |
| `process.env.JWT_SECRET ?? 'dev'`, or the key written in `sign()` or `jwt()` | Stop the server when the variable is missing |
| `decode()` of a JWT with no `verify()` in the file (server only) | `verify()` with your key |
| A password inside what a route replies | Reply only with the fields you need |
| A password stored as it is, with `md5` or with fewer than 10 bcrypt rounds | bcrypt with 10 rounds or more, or argon2 |
| Passwords or tokens in `console.log` or in the log | Remove them from the message |
| `ignoreExpiration: true`, or `jwt.sign()` without `expiresIn` | Sessions that expire |
| A session cookie without `httpOnly` | `httpOnly: true` |
| The session in MMKV without `encryptionKey`, or in your own wrapper around AsyncStorage | Keychain or SecureStore |
| `rejectUnauthorized: false` | Give the certificate with `ca` |
| `error.stack` in the response | Write it to the log |
| Redirects, `fetch` calls or files chosen by the request | A list of allowed values |

This is a pattern check, not a security audit: it does not follow data across files or inspect dependencies. Use `npm audit` for those too.

## clean-code

Default: `warning`. The limits are configurable in [`limits`](configuration.md#platform-and-limits).

| Check | Default limit |
|---|---|
| Code lines per function that is not a component or hook | 60 |
| Code lines per file | 500 |
| Cognitive complexity per function | 15 |
| Nested blocks | 4 |
| Parameters | 4 |
| Explicit `any`, `@ts-ignore`, `@ts-nocheck` | not allowed |
| Exact copies of a function | not allowed |

Blank lines and comments do not count. Cognitive complexity measures how hard the control flow is to follow: nesting weighs more than a flat sequence of conditions. Prefer early returns and named functions over raising the limit. Naming and design quality still need human review.

## unused-export

Default: `warning`. An exported function, class or constant that no other file imports. It suggests that something depends on it, so nobody dares to change it.

```ts
// src/domain/price.ts
export const formatPrice = (n: number) => `$${n}`;  // used by a screen ✔
export const roundPrice = (n: number) => Math.round(n);  // ✖ nobody imports it
```

Remove `export` if it is only used inside the file, or delete it. To avoid false alarms it skips:

- files nobody imports, since they may be a route or the entry point;
- `index.ts` files, types and `export default`;
- names that appear in your tests or in files your configuration ignores.

## contracts

Default: `error`. Checks what your project promises about its Hono and Express routes. It does nothing until you declare [`contracts`](configuration.md#contracts); the `backend` preset includes the first one.

```ts
app.post('/users', async (c) => {
  const user = await c.req.json();        // ✖ uses body without validating it
  return c.json(await saveUser(user));
});

app.post('/users', zValidator('json', userSchema), async (c) => {
  return c.json(await saveUser(c.req.valid('json')));  // ✔
});
```

Data counts as validated when it goes through a validator middleware, the `request` of an OpenAPI route, `schema.parse()` and similar calls, or a project function that validates it inside. An `if (!user.name)` is not enough.

It follows routers across files (`app.route('/users', users)`), prefixes and order: in Hono, a `use()` written after the route does not protect it. It does not follow routers created dynamically or those of other frameworks.

## test-quality

Default: `warning`; the `backend` preset sets it to `error`. Tests that stay green without proving that the code works:

| Pattern | What happens |
|---|---|
| A test with no checks | It passes even when the result is wrong |
| `expect(true).toBe(true)`, `expect(x).toBe(x)` | Always true |
| Only `toBeDefined()`, `toBeTruthy()` or `not.toBeNull()` | A wrong value also passes |
| `vi.mock('./users')` in `users.test.ts` | It tests the mock instead of your code |
| Checking what its own `vi.fn()` returns | The test set that value |
| An `expect` inside a `try` whose `catch` does nothing | The failure is lost |
| Every `expect` inside an `if` or a `catch` | It can finish without checking anything |
| `.skip` and `.only` | Some tests do not run |

It reads `*.test.*` and `*.spec.*` files, which are not part of the architecture and do not change coverage. It accepts `assert`, Testing Library, Supertest and your own helpers. When `verify` finds tests like these, it does not count the tests as evidence even if they pass.

It cannot know whether the expected value is the right one: only you do.

## broken-flow

Default level: `error`. It compiles and looks fine, but does not work when used. This is what AI tools miss most, because each file looks correct on its own.

| Pattern | What happens |
|---|---|
| `navigation.navigate('OrderDetail')`, also through a function of yours, without registering `OrderDetail` | Tapping does nothing |
| `<View>Hello</View>` | React Native does not show the text, and older versions crash the app |
| Importing a package that is neither in `package.json` nor installed | The app does not build; in a standalone script, only the script stops working |
| `<Action label="Pay" />` without the `onPress` your component requires | It fails when tapped |
| `react-native-vision-camera` without `CAMERA` in `AndroidManifest.xml` or its key in `Info.plist` | Android denies access; iOS closes the app |
| `process.env.API_URL` in React Native, or without `EXPO_PUBLIC_` in Expo | It is `undefined` on the phone |
| `app.get('/:id')` written before `app.get('/me')` | `/me` never runs |
| `c.json(findUser(id))` without `await` | The caller receives `{}` |
| A NestJS controller no module registers | Its routes answer 404 |
| A DTO field without any rule | Nest drops it, rejects it or lets any value through |
| A DTO inside another without `@ValidateNested()` | Its fields are not validated |
| Server code or variables in a Next.js client component | The page fails or the value is `undefined` |
| `export default async function` in a component with `'use client'` | React cannot show it |
| A component with `onClick` in Astro without `client:*` | It is shown but does not respond |
| `<button onClick={…}>` in an `.astro` file | Astro does not send it to the browser |
| A NestJS class asking for a service its module does not have | The API does not start |
| `<form onSubmit={save}>` without `preventDefault()` | The page reloads and what was typed is lost |
| `<Image source={{ uri }} />` without a size in React Native | The image cannot be seen |

Screens are followed across files, including React Navigation's static API. If any name is only known at run time, the rule stays silent instead of guessing. It does not check addresses with Expo Router.

Permissions are checked for the most used camera, location, contacts, voice, Bluetooth, biometrics, NFC, calendar and photo libraries. It does not check others.

## api-calls

Default level: `error`. The app calls a route the backend does not publish, or uses another method:

```ts
fetch(`${API}/api/order`);                          // ✖ the backend has /api/orders
fetch(`${API}/api/orders`, { method: 'DELETE' });   // ✖ it only accepts GET and POST
```

It reads `fetch`, axios, ky and ofetch, and routes from Hono, Express, Next and Expo Router. It works out of the box in a monorepo; if the API is another project, set it with [`backend`](configuration.md#backend).

It compares from the end of the address, so it accepts prefixes in the base URL or a proxy. If a call looks nothing like your backend, it assumes it goes to another service and stays silent.

## unfinished

Default level: `warning`. Controls that look finished and do nothing:

```tsx
<Pressable onPress={() => {}}><Text>Pay</Text></Pressable>            // ✖ empty function
<Button title="Send" onPress={() => console.log('send')} />           // ✖ only writes to the console
<button>Save</button>                                                 // ✖ no action
```

Also `onPress={() => navigation.goBack}`, which names the function without calling it, a component that receives `onPress` and does not use it, and a field with `value` where nothing stores what is typed.

It accepts disabled controls, the ones that receive their props from outside, the ones inside a form and the ones with a comment explaining why they are empty.

A button that tells people "coming soon" stays as a notice and does not stop a release: it may be on purpose.

## release-ready

Default level: `warning`. Fine while you develop, but not for release:

- An address such as `http://localhost:3000` or `10.0.2.2` in the app code, without checking `__DEV__`.
- The Android `release` build signed with `signingConfigs.debug`.
- An Android `release` build with `debuggable true`.
- Routes and server actions that change data without checking who is calling. If no route requires a session, it is reported once.
- An iOS app without `PrivacyInfo.xcprivacy`.

When publishing, accepting a finding is not enough: confirmed ones from this rule, `unfinished` and `security` still count in [`autopsia ready`](publish.md).

<a id="memory-leak"></a><a id="render-bottleneck"></a><a id="runtime-safety"></a><a id="scrollview-map"></a><a id="flatlist-performance"></a><a id="component-size"></a>

## React Native and quality rules

They all default to `warning`. Checks specific to React Native do not run on web packages.

| Rule | Detects |
|---|---|
| `memory-leak` | Timers, subscriptions or `Animated.loop()` in a `useEffect` without cleanup on unmount |
| `render-bottleneck` | `value={{…}}` in a Provider without `useMemo`, `.filter().map()` inside JSX, animations without `useNativeDriver`, `console.log` in production, Astro pages that load every island with `client:load` and [derived state](#derived-state) |
| `runtime-safety` | `JSON.parse()` without `try/catch`, empty `catch {}` and `.catch(() => {})`, `fetch` without checking `res.ok`, old responses overwriting new ones, loading states that never end, `.sort()` on state, tokens in `AsyncStorage` and keys written in the code: known formats, the ones their name gives away and database addresses with a password |
| `scrollview-map` | Dynamic lists built with `.map()` inside a `ScrollView` |
| `flatlist-performance` | `FlatList` without `keyExtractor`, with an inline `renderItem` or inside a `ScrollView` |
| `component-size` | Components or hooks over the line limit |

<a id="derived-state"></a>
### Derived state

An effect that only copies into state something you can already compute shows the old value first and renders twice:

```tsx
// Bad
const [total, setTotal] = useState(0);
useEffect(() => { setTotal(items.length); }, [items]);

// Good
const total = items.length;
```

It only warns when the value comes entirely from the dependencies and nothing else changes that state.

## Ignore comments

```ts
// autopsia-ignore-next-line <rule> -- reason
// autopsia-ignore-file <rule> -- reason
```

Place file directives near the top. Omitting the rule suppresses all rules for that line or file; prefer an explicit rule and reason. Suppression applies per import occurrence, so ignoring one import does not suppress others to the same module. Suppressed violations contribute to the suppression count but are not listed.

| Situation | Use |
|---|---|
| Existing debt during adoption | [Baseline](getting-started.md#adopting-autopsia-in-a-legacy-project) |
| Intentional local exception | A named ignore comment with a reason |
| Rule being introduced gradually | `warning` in [configuration](configuration.md) |
| Rule does not apply | `off` in configuration |

## Type imports

Explicit type imports and ordinary bindings resolved exclusively to interfaces or type aliases are excluded. Aliases and named reexports are followed. If a declaration mixes types and values, its complete edge remains. Classes, enums, namespaces, `export *`, side-effect imports and uncertain symbols retain dependencies.

Evidence remains in JSON as `typeOnly`; dependency rules and runtime graph exclude it. Your code is never rewritten, and this does not reproduce every Metro transformation.
