<p align="center"><img src="https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/logo.png" alt="" width="96" height="96"></p>
<h1 align="center">Autopsia</h1>
<p align="center">Dice si tu proyecto está listo para producción, qué lo impide y cómo se arregla.</p>
<p align="center"><a href="README.md">English</a> · Español · <a href="https://sanbenito12.github.io/Autopsia/index.es.html">Web</a> · <a href="https://sanbenito12.github.io/Autopsia/guide/es/">Documentación</a> · <a href="https://sanbenito12.github.io/Autopsia/report.es.html">Informe de ejemplo</a></p>

[![CI](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml/badge.svg)](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Autopsia lee tu proyecto y responde **listo**, **no está listo**, **falta revisar** o **sin comprobar**, siempre con el motivo y la línea exacta. «Listo» solo sale si pasaron el análisis, los tipos, el lint, los tests y la compilación de ese commit. Entiende React Native, Next.js, Astro, NestJS, Hono y cualquier proyecto de TypeScript, uses o no Clean Architecture. Corre en tu equipo y nunca sube código.

```bash
npx github:SanBenito12/Autopsia
```

Necesitas Node 18 o superior. Por ahora se ejecuta desde GitHub: la primera vez tarda un poco más, porque se compila en tu equipo. Con npm 12, escribe `npx --allow-git=all` en lugar de `npx`. En npm sigue la versión 0.6.0, con el nombre `autopsia-rn`. Si el proyecto no tiene configuración, Autopsia detecta tus capas y ofrece guardarlas.

![Revisión de la app de ejemplo desde la terminal](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/demo.png)

## Comandos

| Comando | Qué hace |
|---|---|
| `npx github:SanBenito12/Autopsia` | Revisa la carpeta actual y dice qué arreglar primero |
| `npx github:SanBenito12/Autopsia ready` | Ejecuta también tus tipos, lint, tests y compilación, y dice si está listo |
| `npx github:SanBenito12/Autopsia release` | Compara tu rama con la de producción y te da los pasos en orden |
| `npx github:SanBenito12/Autopsia view` | Abre el informe web con el mapa de tu proyecto |
| `npx github:SanBenito12/Autopsia watch` | Revisa de nuevo cada vez que guardas |
| `npx github:SanBenito12/Autopsia accept` | Acepta los hallazgos de hoy, para que solo falle lo nuevo |
| `npx github:SanBenito12/Autopsia compare antes.json` | Enseña qué mejoró y qué empeoró |
| `npx github:SanBenito12/Autopsia ci` | Para CI: falla si un cambio añade errores |
| `npx github:SanBenito12/Autopsia setup-ci` | Crea el workflow de GitHub Actions |
| `npx github:SanBenito12/Autopsia doctor` | Explica qué falta para un análisis completo |
| `npx github:SanBenito12/Autopsia verify` | Como `ready`, pero sin compilar |
| `npx github:SanBenito12/Autopsia progress` | Mide cuánto está hecho de verdad, pieza por pieza |
| `npx github:SanBenito12/Autopsia tests` | Rompe tu código en una copia y mira si tus tests se enteran |

Todas las opciones están en la [guía de comandos](https://sanbenito12.github.io/Autopsia/guide/es/commands.html). Los anteriores `scan --ci`, `scan --watch` y `scan --update-baseline` siguen funcionando. La terminal usa el idioma de tu sistema; `--lang en` o `--lang es` lo cambia.

## Qué revisa

Cada hallazgo dice si está confirmado, es probable o es una sugerencia. Lo confirmado, y las capas que tú declaraste, impiden publicar; lo probable frena el «Listo» hasta que alguien lo mire. [Qué mira en cada tecnología](https://sanbenito12.github.io/Autopsia/guide/es/stack.html).

| Regla | Ejemplo |
|---|---|
| `dependency-direction` | El dominio importa una implementación de datos |
| `direct-data-access` | Una pantalla llama directamente a `axios`, `fetch()` o `AsyncStorage` |
| `forbidden-external` | El dominio importa React |
| `circular-deps` | Una cadena de imports que vuelve al archivo inicial |
| `feature-boundaries` | Una feature usa archivos internos de otra |
| `domain-purity` | `fetch`, `window` o JSX dentro del dominio |
| `react-hooks` | Hooks condicionales; efectos que no terminan nunca |
| `security` | Tokens en `localStorage`, `eval`, SQL armado con texto, secretos en el código |
| `bug-risk` | Promesas que nadie atiende, `key` ausentes, estado mutado |
| `memory-leak` | Temporizadores o suscripciones que no se limpian |
| `render-bottleneck` | Trabajo repetido en cada render; estado copiado por un efecto |
| `runtime-safety` | `JSON.parse()` sin `try/catch`, cargas que no terminan |
| `scrollview-map`, `flatlist-performance` | Listas largas que renderizan todas sus filas |
| `component-size`, `clean-code` | Archivos y funciones demasiado largos o complejos, `any`, código copiado |
| `unused-export` | Una función exportada que nadie importa |
| `contracts` | Una ruta de Hono o Express que se salta lo que declaraste: validación, sesión… |
| `test-quality` | Tests que salen en verde sin comprobar nada |
| `broken-flow` | Navegar a una pantalla que no existe, texto fuera de `<Text>`, un permiso sin declarar, una ruta tapada por otra |
| `api-calls` | La app llama a una ruta que tu backend no tiene |
| `unfinished` | Un botón que se ve terminado y no hace nada |
| `release-ready` | `localhost` en la app, release firmado con la clave de desarrollo, rutas abiertas |

Cada regla puede ser `error`, `warning` u `off`. [Qué detecta cada una y cómo arreglarlo](https://sanbenito12.github.io/Autopsia/guide/es/rules.html).

Las reglas se adaptan al `package.json` más cercano: un paquete web no recibe consejos de React Native. Se analizan TypeScript, JavaScript y Astro; los archivos `.vue` y `.svelte` no se leen y dejan el resultado en «sin comprobar». Funciona con tus propias capas, con [Feature-Sliced Design](https://sanbenito12.github.io/Autopsia/guide/es/feature-sliced.html), con [features aisladas](https://sanbenito12.github.io/Autopsia/guide/es/features.html), con [Expo Router](https://sanbenito12.github.io/Autopsia/guide/es/expo-router.html) y con [backends de Hono o Express](https://sanbenito12.github.io/Autopsia/guide/es/hono.html).

![El mapa de dependencias de la app de ejemplo](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/graph.png)

## App de escritorio

La misma revisión en una ventana: un resumen de lo que importa, cada hallazgo junto a su código y los pasos para pasar de tu rama a producción.

| Tu equipo | Archivo |
|---|---|
| Mac con chip Apple (M1 o posterior) | [`Autopsia-0.9.0-arm64.dmg`](https://github.com/SanBenito12/Autopsia/releases/download/v0.9.0/Autopsia-0.9.0-arm64.dmg) |
| Mac con Intel | [`Autopsia-0.9.0.dmg`](https://github.com/SanBenito12/Autopsia/releases/download/v0.9.0/Autopsia-0.9.0.dmg) |
| Linux de 64 bits | [`Autopsia-0.9.0.AppImage`](https://github.com/SanBenito12/Autopsia/releases/download/v0.9.0/Autopsia-0.9.0.AppImage) |

macOS pide un paso más la primera vez, porque la app todavía no está firmada por Apple. [Cómo instalarla](https://sanbenito12.github.io/Autopsia/guide/es/desktop.html).

## En CI

```yaml
- uses: actions/checkout@v7
  with: { fetch-depth: 0 }
- uses: actions/setup-node@v7
  with: { node-version: 24 }
- run: npx --yes github:SanBenito12/Autopsia ci --lang es
```

En un pull request solo cuenta lo que añade ese cambio. `setup-ci` escribe el archivo con tus ramas y tu instalador. La [guía de CI](https://sanbenito12.github.io/Autopsia/guide/es/ci.html) explica también el informe HTML y la pestaña Security de GitHub.

## Hasta dónde llega

«Listo» significa que todo lo de la lista pasó, no que la app no tenga bugs: eso no lo puede prometer ninguna herramienta. Autopsia no prueba la app en un teléfono real ni sabe si un test espera el valor correcto. [Qué comprueba y qué no](https://sanbenito12.github.io/Autopsia/guide/es/publish.html).

La app de ejemplo tiene ocho archivos y cinco hallazgos puestos a propósito. Puedes [reproducir el arreglo](https://github.com/SanBenito12/Autopsia/blob/main/docs/before-after.md) que la lleva de cinco a cuatro.

¿Algo no encaja con tu proyecto? [Abre un issue](https://github.com/SanBenito12/Autopsia/issues) con tu estructura de carpetas y el hallazgo con el que no estás de acuerdo. Quita antes el código privado.

MIT © Salvador Castillo
