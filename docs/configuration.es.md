[English](configuration.md) · Español

> Guía de la 0.6.0 local, aún sin publicar. [Instalación local y migración](migration-0.6.es.md).

# Configuración

Todo vive en `autopsia.config.json`, en la raíz de tu proyecto. `npx autopsia-rn@0.6.0 --lang es init` lo genera detectando tu estructura; esta página explica cada campo para cuando quieras ajustarlo.

Desde v0.4, `init` detecta tanto capas directamente bajo `src/` como bajo `src/features/<feature>/`. Genera patrones para las carpetas encontradas; vuelve a revisar el config al añadir nuevas funcionalidades. No infiere restricciones entre features ni configuraciones de monorepos. Con cobertura menor al 80%, muestra hasta cinco archivos sin capa para ayudarte a ajustar los patrones.

`strict: true` exige un scan no vacío y rechaza dependencias calculadas (`import(variable)`, `require(variable)`) que no pueden resolverse estáticamente. Los templates sin interpolación sí se analizan. Un proyecto sin archivos TypeScript ni JavaScript muestra cobertura 0% y análisis incompleto. Las listas del config deben contener strings no vacíos; `strict` debe ser booleano y `rules` un objeto.

Un config completo de referencia:

```json
{
  "layers": [
    {
      "name": "presentation",
      "patterns": ["src/presentation/*", "src/screens/*"],
      "allowedDependencies": ["domain"]
    },
    {
      "name": "domain",
      "patterns": ["src/domain/*"],
      "allowedDependencies": [],
      "forbiddenExternal": ["react", "react-native", "axios", "@supabase"]
    },
    {
      "name": "data",
      "patterns": ["src/data/*"],
      "allowedDependencies": ["domain", "infrastructure"]
    },
    {
      "name": "infrastructure",
      "patterns": ["src/infrastructure/*"],
      "allowedDependencies": ["domain"]
    }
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

## `strict`

Los configs generados por `autopsia init` usan `"strict": true`. Además de evaluar las reglas, exige cobertura completa:

- cero archivos sin capa;
- cero archivos que coincidan con más de una capa;
- cero imports internos sin resolver;
- cero referencias inválidas en el config.

Con `scan --ci`, cualquiera de estas condiciones produce exit code 1. Sin modo estricto se siguen mostrando los problemas de cobertura, pero no hacen fallar CI, preservando compatibilidad con proyectos existentes.

`autopsia init` mide la cobertura inicial del config que genera. Si clasifica menos del 80% de los archivos, avisa que la detección fue parcial y pide ajustar los `patterns` antes de confiar en el scan. Esto es frecuente en proyectos organizados por features (`src/features/*`) o con composition root (`src/app`, `src/di`).

## `layers`

La lista de capas de tu arquitectura. Cada capa:

| Campo | Qué hace |
|---|---|
| `name` | Nombre de la capa. Aparece en el reporte y se usa en `allowedDependencies` de otras capas. |
| `patterns` | Patrones de ruta que identifican los archivos de la capa. `*` matchea cualquier cosa (incluyendo subcarpetas): `"src/domain/*"` cubre `src/domain/entities/User.ts`. Sin `*`, el patrón matchea como substring. Case-insensitive. |
| `allowedDependencies` | De qué capas puede importar esta capa. `[]` = de ninguna. **Si se omite, la capa no tiene restricción** (útil mientras migras capa por capa). |
| `forbiddenExternal` | Paquetes npm prohibidos en esta capa. Matchea por prefijo de paquete: `"@supabase"` bloquea `@supabase/supabase-js`. |

Un archivo se clasifica con la **primera** capa cuyos patterns matcheen — si un archivo podría caer en dos, ordena la más específica primero. Los archivos que no matchean ninguna capa no se evalúan (el reporte dice cuántos quedaron sin capa).

### ¿Por qué esos `allowedDependencies` por defecto?

En Clean Architecture las dependencias apuntan **hacia adentro**: todas las capas pueden conocer al `domain`, y el `domain` no conoce a nadie. Por eso el default de `init` es:

- `presentation → domain` — la UI consume casos de uso.
- `data → domain, infrastructure` — los repositorios implementan contratos del domain apoyándose en clientes de infrastructure.
- `infrastructure → domain` — sí, también: un `UserRepositoryImpl` en infrastructure necesita importar la interfaz `UserRepository` y los `DomainErrors` que va a lanzar. Prohibirlo (versiones ≤ 0.2.0 generaban `[]`) marcaba como violación cada implementación de un contrato — puros falsos positivos.
- `domain → nada` — es el centro; si necesita algo de afuera, define una interfaz y que afuera la implementen.

Lo prohibido es la flecha inversa (`domain → data`, `domain → infrastructure`): el negocio no debe saber cómo se habla con la red o el storage.

### Estructuras no estándar

`patterns` acepta cualquier ruta, así que no necesitas carpetas llamadas "presentation". Ejemplos:

```json
{ "name": "presentation", "patterns": ["app/*", "src/components/*"] }
{ "name": "domain",       "patterns": ["src/core/*", "packages/business-logic/*"] }
```

Monorepo con paquetes por capa:

```json
{ "name": "domain", "patterns": ["packages/domain/*"] }
```

## `dataAccessModules`

Los paquetes npm que Autopsia considera "acceso directo a datos/red" para la regla [`direct-data-access`](rules.es.md#direct-data-access). Agrega los clientes que use tu proyecto:

```json
"dataAccessModules": ["axios", "ky", "@tanstack/react-query", "firebase", "@react-native-async-storage/async-storage"]
```

## `noDirectDataAccessIn`

En qué capas son violación esos módulos y los globales como `fetch` o `localStorage`. Típicamente `["presentation"]`; agrega `"domain"` si no usas `forbiddenExternal` para eso.

## `ignore`

Carpetas a excluir del análisis (además de las que se ignoran siempre: `node_modules`, `dist`, `build`, `.git`, `coverage`, `__tests__`, `__mocks__` y archivos `*.test.*` / `*.spec.*`):

```json
"ignore": ["src/legacy", "e2e"]
```

## `rules`

Severidad por regla. La sección es opcional. Por defecto son `"error"` `dependency-direction`, `direct-data-access`, `forbidden-external`, `circular-deps`, `feature-boundaries`, `domain-purity`, `react-hooks` y `security`; las demás son `"warning"`:

| Nivel | Efecto |
|---|---|
| `"error"` | Se reporta en rojo y falla `scan --ci` |
| `"warning"` | Se reporta en amarillo; `--ci` no falla |
| `"off"` | La regla no corre |

`"warning"` es el punto medio ideal al adoptar una regla nueva: la ves en cada scan sin romper el build de nadie.

## Plataforma y límites

Ambos son opcionales. Estos son los límites por defecto:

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

`platform` acepta `react-native`, `web` o `node`. Si se omite, cada archivo usa el `package.json` más cercano, así que solo hace falta cuando la detección se equivoca. Los límites desconocidos o que no sean enteros positivos se rechazan.

En un proyecto con TypeScript, los archivos JavaScript solo se analizan si pertenecen a una capa; los demás se avisan sin bajar la cobertura. En un proyecto sin TypeScript cuenta todo el JavaScript. Se omiten la configuración de herramientas, como `eslint.config.js`, y las carpetas generadas, como `.next`.

## Baseline (`autopsia-baseline.json`)

No es parte del config: es un archivo aparte que genera `scan --update-baseline` con las violaciones toleradas ([guía](getting-started.es.md#adopting-autopsia-in-a-legacy-project)). Se busca en la raíz escaneada. Commitéalo. `--no-baseline` lo ignora para un scan puntual.

## Path aliases (`@/*`)

Si tu proyecto importa con aliases (`import { X } from '@/domain/...'`), Autopsia los resuelve usando el `tsconfig.json` de la raíz escaneada automáticamente. Si tu tsconfig con `paths` es otro:

```bash
npx autopsia-rn@0.6.0 --lang es scan . --tsconfig ./tsconfig.app.json
```

## Flags de `scan` (referencia rápida)

| Flag | Qué hace |
|---|---|
| `-c, --config <file>` | Ruta al config (default: `autopsia.config.json` en la raíz escaneada) |
| `-o, --output <file>` | Guarda el reporte completo en JSON |
| `--html [file]` | Genera el visor interactivo (default: `autopsia-report.html`) |
| `--open` | Abre el visor al terminar (implica `--html`) |
| `--ci` | Exit code 1 si hay violaciones nuevas de severidad `error` |
| `--max-warnings <n>` | Con `--ci`, falla también si los avisos nuevos superan `n` |
| `--format cli\|github\|json` | Formato de salida. `json` escribe solo el reporte en stdout |
| `--update-baseline` | Registra las violaciones actuales como toleradas |
| `--no-baseline` | Ignora el baseline en este scan |
| `--tsconfig <file>` | tsconfig a usar para resolver path aliases |

## Idioma y alcance

La salida predeterminada está en inglés. Usa `--lang es` antes o después de `scan` o `init` para mostrar español, incluido el HTML. El JSON y baseline v1 mantienen sus mensajes canónicos en español para conservar compatibilidad; los metadatos `diagnostic` son opcionales. Los reportes antiguos sin ellos muestran su texto original.

Autopsia comprueba dependencias y patrones de código contra reglas configuradas. Es análisis estático: no certifica toda la arquitectura ni demuestra que no haya bugs. Los imports exclusivamente de tipos se excluyen de las reglas de dependencias, salvo en [`domain-purity`](rules.es.md#domain-purity).

## Preset revisable y rutas exactas

`init --preset react-native --dry-run` previsualiza la propuesta sin escribir; omite `--dry-run` para crear el archivo. Los presets son `react-native`, `expo` y `web`. Sin `--preset`, `init` usa `web` cuando el `package.json` es de un proyecto web y la detección anterior en los demás. Ninguna modalidad sobrescribe sin `--force`.

El preset `web` reconoce `src/`, un proyecto Next sin `src/` y la carpeta `app/` de Remix. Si existe una capa `domain`, conserva las capas de más abajo. Si no, propone una capa por cada carpeta habitual:

| Capa | allowedDependencies |
|---|---|
| pages | features, components, hooks, application, services, domain, shared |
| features | components, hooks, application, services, domain, shared |
| components | hooks, domain, shared |
| hooks | application, services, domain, shared |
| application | domain |
| services | domain, shared |
| domain, shared | [] |
| composition (`app`, `routes`, `App.tsx`, `main.tsx`, `*.config.ts`…) | Todas las demás capas detectadas |

El preset `react-native`, y `web` cuando hay una capa `domain`, usan estas direcciones:

| Capa | allowedDependencies |
|---|---|
| presentation | application, domain |
| application | domain |
| data | infrastructure, domain |
| infrastructure | domain |
| domain | [] |
| composition | Todas las demás capas detectadas |

Solo se incluyen destinos presentes. El preset añade `src/application`, `src/features/*/application`, `src/app`, `src/di` y el `App.tsx` raíz. Dentro de `src/shared` y `src/features/*/shared`, reconoce únicamente subcarpetas `presentation`, `application`, `domain`, `data` e `infrastructure`. `utils`, `context`, `store`, `config` y otras carpetas ambiguas quedan pendientes; no se infieren límites entre features.

```json
{ "name": "composition", "files": ["App.tsx"], "patterns": ["src/app/*", "src/di/*"], "allowedDependencies": ["presentation", "domain"] }
```

`files` es opcional: rutas exactas relativas a la raíz, sensibles a mayúsculas y con `/`. No admite rutas absolutas, comodines, segmentos vacíos, `.` ni `..`. Una capa necesita al menos una entrada en `patterns` o `files`; ambos pueden combinarse. `files: ["App.tsx"]` no coincide con `src/App.tsx`. Los patrones conservan su semántica anterior. Coincidencias entre distintas capas, sean exactas o por patrón, siguen siendo ambiguas.

## verify

```bash
npx autopsia-rn verify . --lang es --output verify.json
```

Ejecuta el scan y, en paralelo, los tipos, el lint y los tests del propio proyecto. Acepta `-c/--config`, `--tsconfig`, `-o/--output`, `--timeout <segundos>` por comprobación (600 por defecto) y `--lang`. `0`: todo pasó; `1`: algo falló o falta evidencia; `2`: argumentos inválidos.

Ejecuta scripts de `package.json`, así que úsalo solo en proyectos de confianza. Nunca ejecuta scripts con `--fix`, `--write` o `--watch`.

## doctor

```bash
npx autopsia-rn@0.6.0 doctor . --lang es --output doctor.json
npx autopsia-rn@0.6.0 doctor . --config autopsia.config.json --tsconfig tsconfig.json
```

Acepta `[path]`, `-c/--config`, `--tsconfig`, `-o/--output` y `--lang en|es` antes o después del subcomando. `0`: preparado, sin bloqueos; `1`: falta preparación/cobertura; `2`: argumentos, configuración malformada o ejecución inválida.

El JSON estable usa `schemaVersion: 1`, `status` (`ready`, `incomplete`, `error`), rutas de configuración, `typescriptVersion`, `totalFiles`, `coverage` (null si no puede evaluarse), `detected` e `issues`. Cada incidencia incluye `code`, mensaje canónico, recomendación, metadatos de traducción y ubicación cuando existe. Las ambigüedades incluyen `matches` con capa, patrones y archivos exactos. Cambiar idioma solo cambia la consola, no el JSON. Las recomendaciones no se aplican automáticamente.
