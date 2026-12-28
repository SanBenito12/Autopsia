# Primeros pasos

[English](getting-started.md) · Español

Autopsia lee tu proyecto y te dice si está listo para producción: qué lo impide, dónde está y cómo se arregla. Entiende React Native, Next.js, Astro, NestJS, Hono y cualquier proyecto de TypeScript o JavaScript. Todo corre en tu equipo: no sube código a ningún lado.

Necesitas Node 18 o superior. No hay que instalar nada.

## 1. Revisa tu proyecto

Desde la carpeta de tu app:

```bash
npx github:SanBenito12/Autopsia
```

La primera vez tarda un poco más, porque se descarga de GitHub y se compila en tu equipo. Con npm 12, escribe `npx --allow-git=all` en lugar de `npx`; si no, verás el error `EALLOWGIT`.

Verás una respuesta, el motivo y hasta tres cosas que arreglar primero. Con `--all` salen todas.

Si no tienes configuración, Autopsia reconoce tus capas por el nombre de las carpetas y te ofrece guardarlas en `autopsia.config.json`. Acéptalas si encajan con tu proyecto. Si no usas capas, revisa igual los bugs, la seguridad y los ciclos.

## 2. Compruébalo todo

```bash
npx github:SanBenito12/Autopsia ready
```

Lo anterior solo lee el código. `ready` corre además tus tipos, lint, tests y compilación, y es el único que puede decir «Listo para producción». [Qué comprueba y qué no](publish.es.md).

## 3. Míralo en el navegador

```bash
npx github:SanBenito12/Autopsia view
```

Abre un archivo HTML con el mismo resultado y un mapa de tus archivos, agrupados por capa. Las líneas rojas son los imports que no deberían estar. El archivo funciona sin conexión y puedes compartirlo; antes revisa que sus rutas no digan nada privado. [Mira un ejemplo](https://sanbenito12.github.io/Autopsia/report.es.html).

¿Prefieres una ventana en vez de la terminal? Usa la [app de escritorio](desktop.es.md).

<a id="adopting-autopsia-in-a-legacy-project"></a>
## 4. Acepta lo de hoy y bloquea lo nuevo

No hace falta arreglar todo antes de empezar. Acepta los hallazgos actuales una vez:

```bash
npx github:SanBenito12/Autopsia accept
```

Eso crea `autopsia-baseline.json`. Guárdalo en Git junto a `autopsia.config.json`. A partir de ahí solo falla lo nuevo; lo aceptado sigue a la vista en cada revisión.

Cuando arregles algo, ejecuta `accept` otra vez y sube el archivo en el mismo cambio. No lo automatices en CI: aceptaría también los errores nuevos.

## 5. Protege tus pull requests

```bash
npx github:SanBenito12/Autopsia setup-ci
```

Crea el workflow de GitHub Actions. Cada pull request recibe los errores nuevos sobre la línea que los causa. Más detalles en [CI](ci.es.md).

## Qué significan los resultados

- **Listo, no está listo, falta revisar o sin comprobar.** La respuesta. «Listo» solo sale después de `ready`.
- **Impiden publicar.** Fallan seguro, exponen algo o se saltan las capas que declaraste.
- **Míralos tú.** Posibles fallos que dependen de tu caso. Frenan el «Listo» hasta que los arregles o los aceptes uno a uno.
- **Pueden esperar.** Posibles mejoras: no cambian la respuesta.
- **Partes del código sin leer.** Un import que no se encuentra o un tsconfig que no carga. Muchas veces basta con instalar las dependencias; `npx github:SanBenito12/Autopsia doctor` dice cuáles son.

<a id="what-is-clean-architecture"></a>
## ¿Qué es Clean Architecture?

Separar el código en capas y decidir quién puede usar a quién:

```text
presentation → domain ← data
                  ↑       ↓
             infrastructure
```

La interfaz usa los casos de uso del dominio. Datos e infraestructura cumplen los contratos que el dominio define. El dominio no conoce React ni la red. Así puedes cambiar de API sin tocar pantallas y probar la lógica sin montar la app.

Autopsia comprueba las capas que tú definas; no exige estos nombres ni esta forma.

## Hasta dónde llega

Es análisis estático: encuentra patrones conocidos leyendo el código, sin ejecutarlo. No demuestra que tu app no tenga bugs ni sustituye a TypeScript, ESLint o tus pruebas. Para reunir todo eso en un solo resultado usa `npx github:SanBenito12/Autopsia ready`.

## Sigue por aquí

- [¿Listo para producción?](publish.es.md)
- [Qué revisa en cada tecnología](stack.es.md)
- [Todos los comandos](commands.es.md)
- [Configuración](configuration.es.md)
- [Reglas, con ejemplos y arreglos](rules.es.md)
