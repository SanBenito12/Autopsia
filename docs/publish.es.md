# ¿Listo para producción?

[English](publish.md) · Español

Autopsia contesta una pregunta: si puedes publicar. Hay cuatro respuestas.

| Respuesta | Qué significa |
|---|---|
| **Listo para producción** | Todo lo de la lista pasó en ese commit exacto |
| **No está listo** | Algo falla. Arriba está lo que conviene arreglar primero |
| **Falta revisar** | Nada falla seguro, pero hay posibles fallos que nadie ha mirado todavía |
| **Sin comprobar** | Nada falla, pero falta demostrar una parte: no se han corrido los tests o hay código que no se pudo leer |

«Listo» no quiere decir que no haya bugs: eso no lo puede prometer ninguna herramienta.

## Rápida o completa

La revisión rápida lee tu código y tarda segundos. Puede decir que algo falla, pero nunca que está listo:

```bash
npx github:SanBenito12/Autopsia
```

La completa ejecuta además los scripts de tu `package.json`. Es la única que puede decir «Listo», y el comando termina con 0 solo en ese caso:

```bash
npx github:SanBenito12/Autopsia ready
```

```text
  LISTO PARA PRODUCCIÓN
  Todo pasó en el commit 532ab7363e.
  Hono 4
  Rama development, commit 532ab7363e

  ✔ Código           1 aviso puede esperar
  ✔ Tipos            npm run typecheck · 1.2s
  ✔ Lint             npm run lint · 1.1s
  ✔ Tests            npm run test · 1.9s · tests encontrados: 1
  ✔ Compilación      npm run build · 0.9s
```

| Comprobación | Qué usa |
|---|---|
| Código | Las [reglas](rules.es.md) de Autopsia |
| Tipos, lint y tests | Tus scripts o, si no hay, el TypeScript, `astro check`, Vitest o Jest instalado. Los tests corren solos, después de lo demás. Un comando de tests que pasa sin tests, o con tests que no comprueban nada, no cuenta |
| Compilación | `android/gradlew assembleRelease` o tu script `build`. Solo si lo anterior no falla |
| Pantallas (opcional) | Tu script `test:e2e`, o [Maestro](https://maestro.dev) si hay una carpeta `.maestro` y un emulador abierto |
| Plan (opcional) | [`autopsia.plan.json`](commands.es.md#cuánto-falta-autopsia-progress), al 100 % |

Una API en TypeScript puede no necesitar compilación; una app con pantallas, sí. Lo que no se pudo comprobar sale como pendiente, nunca como aprobado. Si lo que falta es de tu equipo (las dependencias, el cliente de Prisma, una variable o la base de datos), lo dice con la orden que lo arregla en vez de culpar a tu código. Ejecuta código de tu proyecto: úsalo solo en los que sean de confianza.

## Qué impide publicar

Cada hallazgo dice cuánta certeza hay:

| Certeza | Qué pasa con ella |
|---|---|
| Confirmado | Falla seguro o expone algo. **Impide publicar** |
| Probable | Suele ser un fallo. **Frena el «Listo»** hasta que lo arregles o digas que está bien |
| Sugerencia | Funciona, pero se puede mejorar. Puede esperar |

En las capas que tú declaraste, cualquier import que se las salte impide publicar. Si no has declarado ninguna, Autopsia usa las que ve en tus carpetas solo como sugerencia y revisa lo demás: bugs, seguridad y ciclos. No hace falta usar Clean Architecture.

Aceptar los hallazgos de hoy con `accept` sirve para seguir trabajando. Un secreto escrito en el código, un botón que no hace nada o una versión firmada con la clave de desarrollo impiden publicar aunque estén aceptados.

Un círculo entre archivos que hoy funciona y un test que no demuestra nada también son probables, pero pueden esperar: no son un fallo de la app.

¿Ya miraste un posible fallo y está bien? Acepta solo ese. En la app, con el botón **Ya lo revisé, está bien**; en la terminal:

```bash
npx github:SanBenito12/Autopsia accept --only src/api.ts:44
```

Se guarda en `autopsia-baseline.json`, así tu equipo también lo ve. Sigue a la vista y puedes volver a contarlo.

Si prefieres dejar el motivo en el código, escríbelo encima de la línea:

```ts
// autopsia-ignore-next-line bug-risk -- el error se muestra en el formulario
```

<a id="release"></a>
## De development a producción: `autopsia release`

Compara la rama en la que trabajas con la que publicas y te dice qué hacer, en orden:

```bash
npx github:SanBenito12/Autopsia release
```

```text
  development → staging
  Casi: staging tiene cambios que development no tiene. Tráelos primero para probar lo que de verdad se publicará

  Se publicaría 1 cambio

  staging tiene 1 cambio que tu rama no tiene
    · Arregla los precios negativos

  Qué hacer, en orden
  1. Trae a una rama aparte lo que staging tiene y development no
       git switch development
       git switch -c sync-staging
       git merge staging
  2. Pasa esa rama a development
       git switch development
       git merge sync-staging
  3. Comprueba development completo: pruebas y compilación
       git switch development
       npx github:SanBenito12/Autopsia ready
  4. Pasa development a staging
       git switch staging
       git merge development
```

También enseña:

- los archivos que Git no puede unir solo y qué cambio hizo cada lado;
- los problemas nuevos que entrarían en producción;
- las variables que producción todavía no usa, las migraciones y las rutas que dejarían de existir.

**Solo lee.** No une ramas, no cambia archivos y no sube nada: las órdenes son para que las copies tú. La unión se prueba en una carpeta temporal.

Elige las ramas por su nombre: trabaja en `development`, `develop` o la actual, y publica en `staging`, `production` o `main`. Si las tuyas son otras, usa `--from` y `--to`, o [guárdalas en la configuración](configuration.es.md#release).

| Opción | Qué hace |
|---|---|
| `--from development` | Rama en la que trabajas |
| `--to staging` | Rama que se publica |
| `-o publicar.json` | Guarda el resultado en JSON |

Necesita Git 2.38 o posterior. Compara con lo que tu equipo sabe de GitHub; si hace días que no lo actualizas, el primer paso será `git fetch`.

## Hasta dónde llega

No compila iOS, no prueba la app en un teléfono real y no mide su velocidad: los avisos de fluidez se deducen leyendo el código. Tampoco sabe si el valor que espera un test es el correcto, ni ve un error de lógica que ningún test cubre: [`autopsia tests`](commands.es.md) te enseña esos huecos. `ready` escribe al final qué queda fuera en tu proyecto.
