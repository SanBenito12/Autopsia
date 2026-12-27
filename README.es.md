<p align="center"><img src="https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/logo.png" alt="" width="96" height="96"></p>
<h1 align="center">Autopsia</h1>
<p align="center">Detecta lo que está matando tu código React Native y TypeScript.</p>
<p align="center"><a href="README.md">English</a> · Español · <a href="https://sanbenito12.github.io/Autopsia/index.es.html">Web</a> · <a href="https://sanbenito12.github.io/Autopsia/guide/es/">Documentación</a> · <a href="https://sanbenito12.github.io/Autopsia/report.es.html">Informe de ejemplo</a></p>

[![CI](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml/badge.svg)](https://github.com/SanBenito12/Autopsia/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Autopsia lee tu proyecto y te enseña qué imports rompen tu arquitectura, dónde se fuga memoria y qué patrones suelen acabar en un bug. Acepta los hallazgos de hoy y, desde ese momento, solo falla lo nuevo. Corre en tu equipo y nunca sube código.

```bash
npx github:SanBenito12/Autopsia
```

Necesitas Node 18 o superior. Por ahora se ejecuta desde GitHub: la primera vez tarda un poco más, porque se compila en tu equipo. Con npm 12, escribe `npx --allow-git=all` en lugar de `npx`. En npm sigue la versión 0.6.0, con el nombre `autopsia-rn`. Si el proyecto no tiene configuración, Autopsia detecta tus capas y ofrece guardarlas.

![Revisión de la app de ejemplo desde la terminal](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/demo.png)

## Comandos

| Comando | Qué hace |
|---|---|
| `npx github:SanBenito12/Autopsia` | Revisa la carpeta actual |
| `npx github:SanBenito12/Autopsia view` | Abre el grafo interactivo en el navegador |
| `npx github:SanBenito12/Autopsia watch` | Revisa de nuevo cada vez que guardas |
| `npx github:SanBenito12/Autopsia accept` | Acepta los hallazgos de hoy, para que solo falle lo nuevo |
| `npx github:SanBenito12/Autopsia compare antes.json` | Enseña qué mejoró y qué empeoró |
| `npx github:SanBenito12/Autopsia ci` | Para CI: falla si hay errores nuevos |
| `npx github:SanBenito12/Autopsia setup-ci` | Crea el workflow de GitHub Actions |
| `npx github:SanBenito12/Autopsia doctor` | Explica qué falta para un análisis completo |
| `npx github:SanBenito12/Autopsia verify` | Ejecuta también tus tipos, lint y pruebas, y da un solo veredicto |
| `npx github:SanBenito12/Autopsia progress` | Mide cuánto está hecho de verdad, pieza por pieza |
| `npx github:SanBenito12/Autopsia ready` | Dice si está todo listo para publicar |
| `npx github:SanBenito12/Autopsia tests` | Rompe tu código en una copia y mira si tus tests se enteran |

Todas las opciones están en la [guía de comandos](https://sanbenito12.github.io/Autopsia/guide/es/commands.html). Los anteriores `scan --ci`, `scan --watch` y `scan --update-baseline` siguen funcionando. La terminal usa el idioma de tu sistema; `--lang en` o `--lang es` lo cambia.

## Qué revisa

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

Las reglas se adaptan al `package.json` más cercano: un paquete web no recibe consejos de React Native. Se analizan TypeScript y JavaScript; los archivos `.vue`, `.svelte` y `.astro` aparecen como no analizados. Funciona con tus propias capas, con [Feature-Sliced Design](https://sanbenito12.github.io/Autopsia/guide/es/feature-sliced.html), con [features aisladas](https://sanbenito12.github.io/Autopsia/guide/es/features.html), con [Expo Router](https://sanbenito12.github.io/Autopsia/guide/es/expo-router.html) y con [backends de Hono o Express](https://sanbenito12.github.io/Autopsia/guide/es/hono.html).

![El grafo de dependencias de la app de ejemplo](https://raw.githubusercontent.com/SanBenito12/Autopsia/main/docs/graph.png)

## App de escritorio

La misma revisión en una ventana, con cada hallazgo junto a su código.

| Tu equipo | Archivo |
|---|---|
| Mac con chip Apple (M1 o posterior) | [`Autopsia-0.8.0-arm64.dmg`](https://github.com/SanBenito12/Autopsia/releases/download/v0.8.0/Autopsia-0.8.0-arm64.dmg) |
| Mac con Intel | [`Autopsia-0.8.0.dmg`](https://github.com/SanBenito12/Autopsia/releases/download/v0.8.0/Autopsia-0.8.0.dmg) |
| Linux de 64 bits | [`Autopsia-0.8.0.AppImage`](https://github.com/SanBenito12/Autopsia/releases/download/v0.8.0/Autopsia-0.8.0.AppImage) |

macOS pide un paso más la primera vez, porque la app todavía no está firmada por Apple. [Cómo instalarla](https://sanbenito12.github.io/Autopsia/guide/es/desktop.html).

## En CI

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with: { node-version: 22 }
- run: npx --yes github:SanBenito12/Autopsia ci --lang es
```

Antes, sube `autopsia.config.json` y `autopsia-baseline.json`. La [guía de CI](https://sanbenito12.github.io/Autopsia/guide/es/ci.html) explica también el informe HTML y la pestaña Security de GitHub.

## Hasta dónde llega

Autopsia es análisis estático: encuentra patrones conocidos y reglas de arquitectura rotas, pero no puede demostrar que una app no tenga bugs. ESLint, TypeScript y tus pruebas siguen haciendo falta.

La app de ejemplo tiene ocho archivos y cinco hallazgos puestos a propósito. Puedes [reproducir el arreglo](https://github.com/SanBenito12/Autopsia/blob/main/docs/before-after.md) que la lleva de cinco a cuatro.

¿Algo no encaja con tu proyecto? [Abre un issue](https://github.com/SanBenito12/Autopsia/issues) con tu estructura de carpetas y el hallazgo con el que no estás de acuerdo. Quita antes el código privado.

MIT © Salvador Castillo
