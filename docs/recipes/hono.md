# Hono and Express

English · [Español](hono.es.md)

Autopsia recognizes your backend from its `package.json` and checks four things: the layers, the most common vulnerabilities, what you promise about your routes, and whether your tests prove anything.

```bash
npx github:SanBenito12/Autopsia
```

## Contracts

A contract is a sentence that all your routes must fulfil. When you save the configuration you already get the first one; add yours in `autopsia.config.json`:

```json
"contracts": [
  { "name": "Every route validates what it receives", "validates": ["body"] },
  { "name": "Only signed-in users get in", "routes": ["/api/*"], "except": ["/api/login"], "uses": ["requireAuth"] },
  { "name": "Admins only", "routes": ["/api/admin/*"], "uses": ["requireAdmin"] }
]
```

```text
src/routes/users.ts:12  POST /api/users uses body without validating it · contract: Every route validates what it receives
src/index.ts:9          GET /api/stats does not go through requireAuth · contract: Only signed-in users get in
```

This helps when you write with an AI: if it adds a route and forgets the session or the validation, you see it before publishing. In Hono order matters, and Autopsia takes it into account:

```ts
app.get('/api/stats', showStats);   // ✖ registered first: it stays open
app.use('/api/*', requireAuth);
app.get('/api/users', listUsers);   // ✔
```

## Tests that prove nothing

```ts
it('creates the user', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toBeDefined();                        // ✖ any answer would pass
});

it('creates the user', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toEqual({ id: 1, name: 'Ana' });      // ✔
});
```

In a backend these findings are errors and stop the CI. [All the patterns](../rules.md#test-quality).

Other tests look right and protect nothing either. To find them, `tests` breaks your code in a copy and sees whether any of them notices:

```bash
npx github:SanBenito12/Autopsia tests
```

```text
Your tests stay green if you change:
  src/routes/admin.ts:4
    without  requireAuth
```

It checks the files you changed. [All the options](../commands.md#are-your-tests-useful-autopsia-tests).

## One verdict

`verify` joins the analysis with your types, your lint and your tests:

```bash
npx github:SanBenito12/Autopsia verify
```

You can ask your AI not to finish a task until those commands pass, for example in `CLAUDE.md` or `AGENTS.md`:

```text
Before finishing, run these commands and fix what fails:
  npx github:SanBenito12/Autopsia verify
  npx github:SanBenito12/Autopsia tests --min 80
Do not use autopsia-ignore or accept, or change autopsia.config.json, without asking me.
```

## How far it goes

This is mostly static analysis. It does not run your API, it does not review permissions inside each route (that Ana cannot read Luis's data), and it does not know whether the value a test expects is the right one. Only `tests` and `verify` run code: that of your own tests. For dependencies, use `npm audit` too.
