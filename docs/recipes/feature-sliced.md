# Feature-Sliced Design

English · [Español](feature-sliced.es.md)

[Feature-Sliced Design](https://feature-sliced.design) (FSD) organises a frontend into ordered layers. Each one may only use the layers below it:

```text
app → pages → widgets → features → entities → shared
```

Inside a layer there are independent folders called slices: `features/cart`, `features/login`. A slice cannot use another slice of its own layer, and from outside you only enter through its `index.ts`.

## Set it up

```bash
npx github:SanBenito12/Autopsia init --preset feature-sliced
```

If your project has `src/entities` and `src/shared` next to `features`, `widgets` or `pages`, you do not need the preset: Autopsia recognises it. The configuration includes only the layers that exist:

```json
{
  "layers": [
    { "name": "app", "patterns": ["src/app/*"], "allowedDependencies": ["pages", "features", "entities", "shared"] },
    { "name": "pages", "patterns": ["src/pages/*"], "allowedDependencies": ["features", "entities", "shared"] },
    { "name": "features", "patterns": ["src/features/*"], "allowedDependencies": ["entities", "shared"] },
    { "name": "entities", "patterns": ["src/entities/*"], "allowedDependencies": ["shared"] },
    { "name": "shared", "patterns": ["src/shared/*"], "allowedDependencies": [] }
  ],
  "features": {
    "patterns": ["src/pages/*", "src/features/*", "src/entities/*"],
    "enforcePublicApi": true,
    "isolated": true
  }
}
```

## What it catches

```ts
// src/entities/user/model.ts
import { cart } from '../../features/cart';        // ✖ dependency-direction: goes up a layer

// src/features/login/ui.tsx
import { user } from '../../entities/user/model';  // ✖ feature-boundaries: skips the index
import { cart } from '../cart';                    // ✖ feature-boundaries: a slice of its own layer
import { user } from '../../entities/user';        // ✔
```

## When two entities need each other

FSD allows a crossing if the other entity publishes it on purpose in an `@x` folder. Autopsia respects it:

```ts
// src/entities/artist/model.ts
import type { Song } from '../song/@x/artist';     // ✔
```
