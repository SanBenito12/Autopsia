# Configuración

[English](configuration.md) · Español

Todo vive en `autopsia.config.json`, en la raíz de tu proyecto. `npx github:SanBenito12/Autopsia init` lo crea con las capas que detecta; esta página explica cada campo para cuando quieras ajustarlo.

`init` reconoce capas bajo `src/` y dentro de cada feature (`src/features/<feature>/`). Si clasifica menos del 80 % de los archivos te avisa y muestra algunos ejemplos: ajusta `patterns` antes de confiar en el resultado.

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
- cero referencias inválidas en el config;
- cero dependencias calculadas, como `import(variable)`, que no se pueden seguir leyendo el código.

En CI, cualquiera de estas condiciones produce exit code 1. Sin modo estricto se siguen mostrando los problemas de cobertura, pero no hacen fallar CI, preservando compatibilidad con proyectos existentes.

## `layers`

La lista de capas de tu arquitectura. Cada capa:

| Campo | Qué hace |
|---|---|
| `name` | Nombre de la capa. Aparece en el reporte y se usa en `allowedDependencies` de otras capas. |
| `patterns` | Patrones de ruta que identifican los archivos de la capa. `*` coincide con cualquier cosa (incluyendo subcarpetas): `"src/domain/*"` cubre `src/domain/entities/User.ts`. Sin `*`, basta con que la ruta contenga el texto. No distingue mayúsculas. |
| `allowedDependencies` | De qué capas puede importar esta capa. `[]` = de ninguna. **Si se omite, la capa no tiene restricción** (útil mientras migras capa por capa). |
| `forbiddenExternal` | Paquetes npm prohibidos en esta capa. Coincide por prefijo de paquete: `"@supabase"` bloquea `@supabase/supabase-js`. |

Cada archivo debe coincidir con una sola capa: si coincide con dos, cuenta la primera y el análisis queda marcado como ambiguo. Los que no coinciden con ninguna no se comparan con las reglas de dependencias; el reporte dice cuántos son.

### ¿Por qué esos `allowedDependencies` por defecto?

En Clean Architecture las dependencias apuntan **hacia adentro**: todas las capas pueden conocer al `domain`, y el `domain` no conoce a nadie. Por eso el default de `init` es:

- `presentation → domain` — la UI consume casos de uso.
- `data → domain, infrastructure` — los repositorios implementan contratos del domain apoyándose en clientes de infrastructure.
- `infrastructure → domain` — sí, también: un `UserRepositoryImpl` en infrastructure necesita importar la interfaz `UserRepository` y los `DomainErrors` que va a lanzar. Prohibirlo marcaría cada implementación de un contrato.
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

Carpetas a excluir del análisis (además de las que se ignoran siempre: `node_modules`, `dist`, `build`, `coverage`, `e2e`, `__tests__`, `__mocks__`, carpetas ocultas (`.git`, `.storybook`…), `*.stories.*` y archivos `*.test.*` / `*.spec.*`):

```json
"ignore": ["src/legacy", "scripts"]
```

## `rules`

Severidad por regla. La sección es opcional. Por defecto son `"error"` `dependency-direction`, `direct-data-access`, `forbidden-external`, `circular-deps`, `feature-boundaries`, `domain-purity`, `react-hooks`, `security`, `contracts`, `broken-flow` y `api-calls`; las demás son `"warning"`:

| Nivel | Efecto |
|---|---|
| `"error"` | Falla en CI con lo que está [confirmado](rules.es.md#cuánta-certeza-tiene-cada-hallazgo); lo dudoso queda como aviso |
| `"warning"` | Avisa; no falla en CI |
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

No es parte del config: es un archivo aparte que genera `accept` con las violaciones toleradas ([guía](getting-started.es.md#adopting-autopsia-in-a-legacy-project)). Se busca en la raíz escaneada. Guárdalo en Git. `--no-baseline` lo ignora para un scan puntual.

## Path aliases (`@/*`)

Si tu proyecto importa con aliases (`import { X } from '@/domain/...'`), Autopsia los resuelve usando el `tsconfig.json` de la raíz escaneada automáticamente. Si tu tsconfig con `paths` es otro:

```bash
npx github:SanBenito12/Autopsia --tsconfig ./tsconfig.app.json
```

## `features`

Aísla carpetas independientes, como `src/features/cart` y `src/features/login`:

```json
"features": {
  "patterns": ["src/features/*"],
  "enforcePublicApi": true,
  "allowedCrossImports": { "checkout": ["auth"] },
  "isolated": false
}
```

| Campo | Qué hace |
|---|---|
| `patterns` | Dónde están las features |
| `enforcePublicApi` | Desde fuera solo se puede importar su `index.ts` (activo por defecto; `init` lo apaga si tus features todavía no tienen `index.ts`) |
| `allowedCrossImports` | Qué features puede usar cada una. La que no aparece no tiene límite |
| `isolated` | Ninguna feature puede usar otra de su misma carpeta. Es la regla de [Feature-Sliced Design](recipes/feature-sliced.es.md) |

## `backend`

Carpeta de tu API cuando vive en otro proyecto. Con ella, la regla [`api-calls`](rules.es.md#api-calls) comprueba que la app solo llama a rutas que existen, y `autopsia progress` revisa también ese código:

```json
"backend": "../mi-api"
```

La ruta es relativa a la carpeta que revisas. En un monorepo que se revisa entero no hace falta.

## `release`

Ramas que compara [`autopsia release`](publish.es.md#release). Solo hace falta si no las adivina por su nombre:

```json
"release": { "from": "development", "to": "staging" }
```

## `contracts`

Frases que todas tus rutas de Hono o Express deben cumplir. Las comprueba la regla [`contracts`](rules.es.md#contracts):

```json
"contracts": [
  { "name": "Toda ruta valida lo que recibe", "validates": ["body", "query"] },
  { "name": "Solo entra quien tiene sesión", "routes": ["/api/*"], "except": ["/api/login"], "uses": ["requireAuth"] }
]
```

| Campo | Qué hace |
|---|---|
| `name` | La frase que verás cuando una ruta no cumpla |
| `routes` | A qué rutas obliga, con su prefijo completo. Sin él, a todas. `/api/*` incluye `/api` |
| `except` | Rutas que quedan fuera |
| `validates` | Datos que deben pasar por un esquema: `body`, `query` o `params` |
| `uses` | Nombres del middleware por el que debe pasar la petición |

Cada contrato necesita `validates` o `uses`. Si no coincide con ninguna ruta, Autopsia avisa: un contrato que no alcanza a nadie no protege nada.

## Presets y rutas exactas

`init --preset react-native --dry-run` previsualiza la propuesta sin escribir; omite `--dry-run` para crear el archivo. Los presets son `react-native`, `expo`, `web`, [`backend`](recipes/hono.es.md) y [`feature-sliced`](recipes/feature-sliced.es.md). Sin `--preset`, `init` elige según la estructura del proyecto y su `package.json`. Ninguna modalidad sobrescribe sin `--force`.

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

El preset `backend` se elige solo con Hono, Express, Fastify, Koa, NestJS y otros. Reconoce carpetas (`src/services`), módulos (`users.service.ts`) y archivos sueltos (`src/db.ts`):

| Capa | allowedDependencies |
|---|---|
| routes (`controllers`, `handlers`…) | middleware, services, schemas, domain, shared |
| jobs, middleware | services, schemas, domain, shared |
| services | repositories, database, schemas, domain, shared |
| repositories | database, schemas, domain, shared |
| schemas | database, domain, shared |
| database (`db`, `models`…) | domain, shared |
| domain, shared | [] |
| composition (`index.ts`, `app.ts`, `server.ts`…) | Todas las demás capas detectadas |

Si no hay `services`, las rutas pueden usar `repositories` o, si tampoco existe, `database`.

El preset `react-native`, y `web` o `backend` cuando hay una capa `domain`, usan estas direcciones:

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

`files` es opcional: rutas exactas relativas a la raíz, sensibles a mayúsculas y con `/`. No admite rutas absolutas, comodines, segmentos vacíos, `.` ni `..`. Una capa necesita al menos una entrada en `patterns` o `files`; ambos pueden combinarse. `files: ["App.tsx"]` no coincide con `src/App.tsx`. Coincidencias entre distintas capas, sean exactas o por patrón, siguen siendo ambiguas.

## Reporte de `doctor` en JSON

`npx github:SanBenito12/Autopsia doctor -o doctor.json` guarda `schemaVersion`, `status` (`ready`, `incomplete` o `error`), las rutas de configuración, `coverage`, `detected` e `issues`. Cada problema trae su código, un mensaje, una recomendación y su ubicación. Las capas ambiguas incluyen qué patrones coinciden.
