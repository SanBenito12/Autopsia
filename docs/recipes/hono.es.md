# Hono y Express

[English](hono.md) · Español

Autopsia reconoce tu backend por su `package.json` y comprueba cuatro cosas: las capas, las vulnerabilidades más comunes, lo que prometes sobre tus rutas y si tus tests demuestran algo.

```bash
npx github:SanBenito12/Autopsia
```

## Contratos

Un contrato es una frase que todas tus rutas deben cumplir. Al guardar la configuración ya tienes el primero; añade los tuyos en `autopsia.config.json`:

```json
"contracts": [
  { "name": "Toda ruta valida lo que recibe", "validates": ["body"] },
  { "name": "Solo entra quien tiene sesión", "routes": ["/api/*"], "except": ["/api/login"], "uses": ["requireAuth"] },
  { "name": "Solo administración", "routes": ["/api/admin/*"], "uses": ["requireAdmin"] }
]
```

```text
src/routes/users.ts:12  POST /api/users usa body sin validar · contrato: Toda ruta valida lo que recibe
src/index.ts:9          GET /api/stats no pasa por requireAuth · contrato: Solo entra quien tiene sesión
```

Es útil si escribes con una IA: cuando añade una ruta y olvida la sesión o la validación, lo ves antes de publicar. En Hono el orden cuenta, y Autopsia lo tiene en cuenta:

```ts
app.get('/api/stats', showStats);   // ✖ se registra antes: queda abierta
app.use('/api/*', requireAuth);
app.get('/api/users', listUsers);   // ✔
```

## Tests que no demuestran nada

```ts
it('crea el usuario', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toBeDefined();                        // ✖ cualquier respuesta pasaría
});

it('crea el usuario', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toEqual({ id: 1, name: 'Ana' });      // ✔
});
```

En un backend, estos avisos son errores y frenan el CI. [Todos los patrones](../rules.es.md#test-quality).

Otros tests parecen correctos y tampoco protegen nada. Para encontrarlos, `tests` rompe tu código en una copia y mira si alguno se entera:

```bash
npx github:SanBenito12/Autopsia tests
```

```text
Tus tests siguen en verde si cambias:
  src/routes/admin.ts:4
    sin  requireAuth
```

Revisa los archivos que cambiaste. [Todas las opciones](../commands.es.md#tus-tests-sirven-autopsia-tests).

## Un solo veredicto

`verify` une el análisis con tus tipos, tu lint y tus tests:

```bash
npx github:SanBenito12/Autopsia verify
```

Puedes pedirle a tu IA que no dé una tarea por terminada hasta que esos comandos pasen, por ejemplo en `CLAUDE.md` o `AGENTS.md`:

```text
Antes de terminar, ejecuta estos comandos y corrige lo que falle:
  npx github:SanBenito12/Autopsia verify
  npx github:SanBenito12/Autopsia tests --min 80
No uses autopsia-ignore, accept ni cambies autopsia.config.json sin preguntarme.
```

## Hasta dónde llega

Es sobre todo análisis estático. No ejecuta tu API, no revisa los permisos dentro de cada ruta (que Ana no pueda leer los datos de Luis) y no sabe si el valor que espera un test es el correcto. Solo `tests` y `verify` ejecutan código: el de tus propios tests. Para las dependencias usa también `npm audit`.
