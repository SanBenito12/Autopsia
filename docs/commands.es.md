# Comandos

[English](commands.md) · Español

Todos se ejecutan desde la carpeta de tu proyecto con `npx github:SanBenito12/Autopsia`. Si quieres revisar otra carpeta, escríbela al final: `npx github:SanBenito12/Autopsia view apps/mobile`.

## Para el día a día

| Comando | Qué hace |
|---|---|
| `autopsia` | Revisa la carpeta actual, aunque no tenga configuración |
| `autopsia view` | Abre el grafo interactivo en el navegador |
| `autopsia watch` | Revisa de nuevo cada vez que guardas un archivo |
| `autopsia accept` | Acepta los hallazgos de hoy: solo fallará lo nuevo |
| `autopsia compare antes.json` | Muestra qué cambió desde un reporte anterior |

Para comparar, guarda primero un reporte:

```bash
npx github:SanBenito12/Autopsia -o antes.json
# …haces tus cambios…
npx github:SanBenito12/Autopsia compare antes.json
```

`compare` incluye los hallazgos aceptados y no cambia lo que falla en CI.

## Para preparar el proyecto

| Comando | Qué hace |
|---|---|
| `autopsia init` | Crea `autopsia.config.json` con las capas detectadas |
| `autopsia doctor` | Explica qué archivos faltan por clasificar y por qué |
| `autopsia setup-ci` | Crea el workflow de GitHub Actions |

`init` acepta `--preset react-native`, `expo`, `web`, `backend` o `feature-sliced`; sin él, elige según tu proyecto. Con `--dry-run` enseña la propuesta sin escribir nada. Si ya tienes una configuración no la toca, salvo que uses `--force`.

`doctor` solo revisa la preparación, no las reglas. La consola muestra hasta diez problemas; con `-o doctor.json` los guarda todos.

## Para CI

| Comando | Qué hace |
|---|---|
| `autopsia ci` | Revisa y termina con error si hay errores nuevos |
| `autopsia verify` | Lo anterior más los tipos, el lint y los tests del proyecto |
| `autopsia tests` | Rompe tu código en una copia y mira si tus tests se enteran |

`verify` ejecuta los scripts de tu `package.json`, así que úsalo solo en proyectos de confianza. Omite los que reescriben archivos (`--fix`, `--write`) o no terminan (`--watch`). Si falta una pieza, por ejemplo no hay tests, el resultado es incompleto y no aprobado.

## ¿Tus tests sirven? `autopsia tests`

Un test en verde no demuestra mucho si seguiría en verde con el código roto. `tests` hace un cambio cada vez, como quitar una validación o `requireAuth`, ejecuta tus tests y apunta si alguno falla:

```text
8 de 21 cambios detectados (38%)

Tus tests siguen en verde si cambias:
  src/routes/admin.ts:4
    sin  requireAuth
  src/services/users.ts:6
    sin  if (age < 18) throw new Error('Debe ser mayor de edad');

Ningún test usa estos archivos:
  src/services/mail.ts
```

Trabaja en una copia temporal que borra al terminar; tus archivos no se tocan. Con Vitest y Jest solo ejecuta los tests relacionados con cada archivo. Con otros, el script `test` completo en cada cambio.

| Opción | Qué hace |
|---|---|
| (ninguna) | Revisa los archivos que cambiaste según Git |
| `--all` | Revisa todo el proyecto |
| `--file src/users.ts` | Revisa ese archivo; se puede repetir |
| `--max 60` | Prueba más cambios (30 por defecto), empezando por los de más riesgo |
| `--min 80` | Sale con 1 si se detecta menos del 80 % |
| `--timeout 300` | Segundos en total (600 por defecto); al acabarse muestra lo que dio tiempo a probar |

**Nunca lo uses contra datos reales:** ejecuta tus tests con el código roto. Si una variable como `DATABASE_URL` apunta fuera de tu equipo, se detiene. Pon una base de datos de pruebas en `.env.test`; si la tuya es remota pero de pruebas, añade `--allow-remote-db`. No puede detectar otros servicios, como correos o pagos: simúlalos en tus tests.

No hace falta llegar al 100 %: algunos cambios no importan.

## scan: todas las opciones

Los comandos cortos son atajos de `scan`. Cuando necesites combinar opciones, úsalo directamente:

| Opción | Qué hace |
|---|---|
| `-c, --config <archivo>` | Otra configuración (por defecto `autopsia.config.json`) |
| `--tsconfig <archivo>` | tsconfig con el que se resuelven los alias |
| `-o, --output <archivo>` | Guarda el reporte completo en JSON |
| `--html [archivo]` | Crea el grafo (por defecto `autopsia-report.html`) |
| `--open` | Abre el grafo al terminar |
| `--ci` | Termina con 1 si hay errores nuevos |
| `--max-warnings <n>` | Con `--ci`, falla también si hay más de `n` avisos nuevos |
| `--compare <archivo>` | Compara con un reporte JSON anterior |
| `--update-baseline` | Acepta los hallazgos actuales |
| `--no-baseline` | Muestra todo, también lo aceptado |
| `-w, --watch` | Revisa con cada cambio |
| `--format <formato>` | `cli`, `github`, `json` o `sarif` |

Con `json` y `sarif` la salida es solo el reporte, para que puedas pasarlo a otro programa.

| Atajo | Equivale a |
|---|---|
| `autopsia view` | `autopsia scan --html --open` |
| `autopsia watch` | `autopsia scan --watch` |
| `autopsia accept` | `autopsia scan --update-baseline` |
| `autopsia compare antes.json` | `autopsia scan --compare antes.json` |
| `autopsia ci` | `autopsia scan --ci` |

La única diferencia: `autopsia`, `view` y `watch` funcionan sin configuración usando las capas detectadas; `scan`, `accept`, `compare` y `ci` la exigen.

## Idioma

En la terminal usa el idioma de tu sistema (español o inglés). En CI y al redirigir la salida siempre es inglés, para que no cambie según la máquina. `--lang es` o `--lang en` mandan sobre todo lo demás y valen antes o después del comando.

El JSON y el baseline guardan siempre los mismos textos, sin importar el idioma.

## Códigos de salida

| Código | Significa |
|---|---|
| `0` | Todo bien. Sin `ci`, también cuando hay hallazgos |
| `1` | En CI, hay errores nuevos o, con `strict: true`, el análisis quedó incompleto. En `doctor` y `verify`, falta algo |
| `2` | No se pudo revisar: falta la configuración, está mal escrita o la ruta no existe |
