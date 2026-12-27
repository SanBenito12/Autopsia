# Autopsia · Referencia de la primera entrega

La revisión `c6ed76e` es la referencia para evaluar el rediseño y las optimizaciones. El ejercicio usa [sample-app](../../fixtures/sample-app) y se puede repetir sin modificar el ejemplo ni guardar preferencias de usuario.

## Recorrido antes del rediseño

| Vista | Qué debe conservarse |
| --- | --- |
| [Bienvenida](capturas/01-bienvenida.png) | Selector de carpeta, zona de arrastre, idioma y recorrido |
| [Análisis](capturas/02-analisis.png) | Proyecto activo y progreso mientras se resuelven imports |
| [Hallazgos](capturas/03-hallazgos.png) | Resumen por capa, filtros y detalle del ciclo en helperA.ts con línea de código |
| [Grafo](capturas/04-grafo.png) | Cuatro capas, búsqueda, leyenda de infracciones y centrado |
| [Diagnóstico](capturas/05-doctor.png) | Cobertura, configuración detectada y estado de preparación |
| [Configuración](capturas/06-config.png) | Ruta de la configuración y acción para aceptar deuda |
| [Informe HTML](capturas/07-informe.png) | Grafo y lista de hallazgos del mismo análisis sin recursos externos |

Capturas en español, tema oscuro, 1280 × 800. El [script](../../scripts/fase1/capture.cjs) usa Chromium, el renderer compilado y las respuestas reales del motor de escritorio. Simula el puente IPC, los diálogos y la espera de carga. Sustituye la ruta local y bloquea solicitudes externas. Queda pendiente validar manualmente la ventana nativa, el arrastre y la apertura del HTML por doble clic.

## Contrato de resultados

[scanProject](../../src/application/scan.ts) devuelve `ok`. En caso de error, `error.code` distingue ruta inexistente, configuración ausente o inválida, error de lectura y tsconfig ausente. El consumidor debe mostrar el error y permitir corregirlo. Con éxito entrega `config`, `configPath`, `allViolations` y `result`. La lista completa incluye la deuda tolerada.

El [motor de escritorio](../../desktop/src/main/engine.ts) traduce el resultado y añade `edges`, `coveragePercent`, `hasBaseline`, `configPath` y `durationMs`. Antes de capturar se contrastan grafo, archivos y salud por capa, completitud y tuplas de regla, archivo, línea y severidad con el JSON de la CLI. Se excluyen del cotejo los tiempos y la prosa traducida.

- El ejemplo clasifica 8 archivos y resuelve 9 dependencias internas. Hay 5 de ejecución y 4 solo de tipos. La vista de ciclos debe distinguirlas.
- Los 5 errores corresponden a dos infracciones de dirección, una dependencia externa prohibida, un acceso directo a datos y un ciclo. Los identificadores se mantienen en español e inglés.
- Al aceptar la deuda, quedan 0 nuevos y 5 tolerados. La salud de presentación, dominio, datos e infraestructura sigue en 50, 50, 100 y 100 %. Al retirar el import de helperB.ts desaparece el ciclo. Quedan 4 persistentes, 1 resuelto y 0 nuevos. Presentación sube al 75 %.
- Una cobertura de clasificación del 100 % puede coexistir con `analysis.complete === false`. En modo estricto se bloquea CI aunque la lista de errores nuevos esté vacía.

### Casos de regresión

| Proyecto | Válido | Infracción o análisis incompleto | Caso que requiere contexto |
| --- | --- | --- | --- |
| React Native | Limpieza del intervalo al desmontar | Intervalo sin limpieza | Limpieza de otro identificador, pendiente de PR 3 |
| Expo | Efecto con limpieza | Intervalo sin limpieza | Efectos anidados, pendientes de PR 3 |
| React web | Efecto con limpieza | Intervalo sin limpieza | Plataforma del paquete más cercano en monorepo |
| JS y TS | JSX con alias resoluble | Import relativo inexistente en JSX | Separar clasificación de resolución y tipos de ejecución |

Véanse [contrato](../../tests/phase1-contract.test.ts), [proyectos web](../../tests/web-projects.test.ts) y [tipos](../../tests/semantic-types.test.ts). Un aviso de intervalo indica riesgo estático. No mide memoria en ejecución.

La [prueba de CLI](../../scripts/fase1/ci-contract.cjs) usa una copia temporal. Comprueba salida 2 sin configuración, 1 con errores, 0 con deuda aceptada, 1 con un acceso directo nuevo, 1 con import pendiente y 0 al corregirlo. Verifica que el archivo de referencia conserva los mismos bytes.

## Medición inicial

[Datos y muestras](mediciones.json) · Linux, Node 26.13.1, Intel i3-1005G1. Ambas CLI declaran 0.6.0. Se identifican por procedencia. Cada celda de tiempos indica mediana / máximo en ms. La memoria es el máximo RSS en KiB hasta escribir el informe.

| Escenario | Rama | npm | RSS rama / npm | Incluidos / excluidos | Resueltos / pendientes | Hallazgos rama / npm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Autopsia | 2333,5 / 2644 | 1819,5 / 2163 | 294536 / 274800 | 99 / 87 | 305 / 0 | 0 / 0 |
| Zustand | 1992,5 / 2151 | 1466,5 / 1893 | 276552 / 245416 | 15 / 37 | 23 / 0 | 38 / 0 |
| Ejemplo multicapa | 1173 / 1294 | 719,5 / 790 | 237172 / 204984 | 8 / 0 | 9 / 0 | 5 / 5 |
| Ejemplo en observación | 447 / 530 | 342 / 368 | 316588 / 306784 | 8 / 0 | 9 / 0 | 5 / 5 |

Todos los archivos incluidos se clasificaron. Los excluidos son fuentes JS/TS versionadas fuera del grafo. Autopsia y Zustand usan la configuración de una capa del [benchmark público](../benchmark.cjs). El ejemplo usa su configuración real. En Zustand la rama devuelve 36 avisos de `clean-code` y 2 de `runtime-safety`. La comparación con npm incluye trabajo distinto y no permite atribuir la diferencia a una optimización concreta.

El [medidor](../../scripts/fase1/measure.cjs) trabaja en copias temporales de revisiones fijas. Ejecuta en serie un calentamiento y diez procesos nuevos por escenario hasta su salida, sin vaciar la caché del sistema. En observación descarta una edición inicial y cronometra 30 cambios de comentario en helperB.ts hasta recibir la señal de escritura, incluidos los 200 ms de espera. Comprueba los recuentos tras cada edición. El RSS acumulado del proceso no basta para demostrar estabilidad de memoria. Para la PR 4, reducir 25 % la mediana de 447 ms exige llegar a 335,25 ms o menos en condiciones comparables y validar paridad completa.

En el [perfil local](perfil.json), resolver imports ocupó 1367 de 1533 ms del escaneo del ejemplo. Es una ejecución instrumentada. Los tiempos anidados se solapan y la carga diferida de TypeScript puede estar incluida en la resolución. Conviene aislar ese coste antes de elegir una caché.

## Reproducción desde la raíz

Con Git, Node y npm, usar una carpeta temporal para los resultados. El perfil instrumenta módulos compilados en un proceso separado. La CLI habitual conserva su formato.

```bash
npm ci
npm run build
npm --prefix desktop ci
npm --prefix desktop run build
npm test -- --maxWorkers=1
node scripts/fase1/ci-contract.cjs
tmp=$(mktemp -d)
node scripts/fase1/profile.cjs > "$tmp/perfil.json"
npm install --prefix "$tmp" --ignore-scripts autopsia-rn@0.6.0 playwright@1.62.1
"$tmp/node_modules/.bin/playwright" install chromium
NODE_PATH="$tmp/node_modules" node scripts/fase1/capture.cjs "$tmp/capturas"
node scripts/fase1/measure.cjs "$tmp/mediciones.json" local=dist/index.js npm="$tmp/node_modules/autopsia-rn/dist/index.js"
```

Para repetir la referencia, compilar antes de introducir cambios en el motor. Se puede indicar un ejecutable con `CHROMIUM_BIN` y un clon local de Zustand con `ZUSTAND_REPO`. La autoauditoría del producto incluye los scripts de medición y el benchmark público. Sus exclusiones explícitas cubren los recursos y cuatro scripts de la portada independiente, que se conservan intactos.
