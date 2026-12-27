# Primeros pasos

[English](getting-started.md) · Español

Autopsia lee tu proyecto React Native, React o TypeScript y te dice qué dependencias rompen tu arquitectura, dónde se fuga memoria y qué patrones suelen acabar en un bug. Todo corre en tu equipo: no sube código a ningún lado.

Necesitas Node 18 o superior. No hay que instalar nada.

## 1. Revisa tu proyecto

Desde la carpeta de tu app:

```bash
npx github:SanBenito12/Autopsia
```

La primera vez tarda un poco más, porque se descarga de GitHub y se compila en tu equipo. Con npm 12, escribe `npx --allow-git=all` en lugar de `npx`; si no, verás el error `EALLOWGIT`.

Si no tienes configuración, Autopsia reconoce tus capas por el nombre de las carpetas y te ofrece guardarlas en `autopsia.config.json`. Acéptalas si encajan con tu proyecto.

El resultado muestra qué parte del proyecto pudo comprobar, los hallazgos con su archivo y línea, y qué arreglar primero.

## 2. Míralo como grafo

```bash
npx github:SanBenito12/Autopsia view
```

Abre en el navegador un archivo HTML con todos tus archivos agrupados por capa. Las líneas rojas son los imports que rompen una regla. El archivo funciona sin conexión y puedes compartirlo; antes revisa que sus rutas no digan nada privado. [Mira un ejemplo](https://sanbenito12.github.io/Autopsia/report.es.html).

¿Prefieres una ventana en vez de la terminal? Usa la [app de escritorio](desktop.es.md).

<a id="adopting-autopsia-in-a-legacy-project"></a>
## 3. Acepta lo de hoy y bloquea lo nuevo

No hace falta arreglar todo antes de empezar. Acepta los hallazgos actuales una vez:

```bash
npx github:SanBenito12/Autopsia accept
```

Eso crea `autopsia-baseline.json`. Guárdalo en Git junto a `autopsia.config.json`. A partir de ahí solo falla lo nuevo; lo aceptado sigue a la vista en cada revisión.

Cuando arregles algo, ejecuta `accept` otra vez y sube el archivo en el mismo cambio. No lo automatices en CI: aceptaría también los errores nuevos.

## 4. Protege tus pull requests

```bash
npx github:SanBenito12/Autopsia setup-ci
```

Crea el workflow de GitHub Actions. Cada pull request recibe los errores nuevos sobre la línea que los causa. Más detalles en [CI](ci.es.md).

## Qué significan los resultados

- **Cobertura.** Porcentaje de archivos que pertenecen a una capa. Un archivo sin capa no se compara con las reglas de dependencias, así que una cobertura baja significa que falta ajustar la configuración. `npx github:SanBenito12/Autopsia doctor` dice qué archivos faltan.
- **Salud por capa.** Porcentaje de archivos sin hallazgos, incluidos los aceptados. No es una nota general de calidad.
- **Análisis completo.** Todos los archivos tienen una sola capa y todos los imports internos se encontraron. Con `strict: true`, un análisis incompleto también falla en CI.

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

Es análisis estático: encuentra patrones conocidos leyendo el código, sin ejecutarlo. No demuestra que tu app no tenga bugs ni sustituye a TypeScript, ESLint o tus pruebas. Para reunir todo eso en un solo resultado usa `npx github:SanBenito12/Autopsia verify`.

## Sigue por aquí

- [Todos los comandos](commands.es.md)
- [Configuración](configuration.es.md)
- [Reglas, con ejemplos y arreglos](rules.es.md)
