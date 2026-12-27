# Feature-Sliced Design

[English](feature-sliced.md) · Español

[Feature-Sliced Design](https://feature-sliced.design) (FSD) organiza el frontend en capas ordenadas. Cada una solo puede usar las que tiene debajo:

```text
app → pages → widgets → features → entities → shared
```

Dentro de una capa hay carpetas independientes, los slices: `features/cart`, `features/login`. Un slice no puede usar otro de su misma capa, y desde fuera solo se entra por su `index.ts`.

## Configurarlo

```bash
npx github:SanBenito12/Autopsia init --preset feature-sliced
```

Si tu proyecto tiene `src/entities` y `src/shared` junto a `features`, `widgets` o `pages`, no hace falta el preset: Autopsia lo reconoce. La configuración incluye solo las capas que existen:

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

## Qué detecta

```ts
// src/entities/user/model.ts
import { cart } from '../../features/cart';        // ✖ dependency-direction: sube de capa

// src/features/login/ui.tsx
import { user } from '../../entities/user/model';  // ✖ feature-boundaries: se salta el index
import { cart } from '../cart';                    // ✖ feature-boundaries: otro slice de su capa
import { user } from '../../entities/user';        // ✔
```

## Cuando dos entidades se necesitan

FSD permite un cruce si la otra entidad lo publica a propósito en una carpeta `@x`. Autopsia lo respeta:

```ts
// src/entities/artist/model.ts
import type { Song } from '../song/@x/artist';     // ✔
```
