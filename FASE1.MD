# Fase 1 · Autopsia

**Detecta lo que está matando tu código.**

Estado inicial · Plan pendiente de ejecución. Las casillas se marcan al adjuntar evidencia en la revisión correspondiente.

## Punto de partida

El objetivo es que una persona pueda abrir su proyecto, localizar una infracción, entender su causa y confirmar la corrección sin perder el contexto. La app de escritorio y el informe HTML deben dar el mismo diagnóstico que la CLI.

- **Base técnica de referencia** — `origin/claude/exciting-ritchie-f4y41p`, commit `c6ed76e`. Las rutas de este plan corresponden a esa revisión. El checkout local de redacción está en `main` y tiene cambios web pendientes. Preservarlos antes de cambiar de rama. Confirmar la base de integración y adaptar las rutas si ya se fusionó.
- **Referencia visual** — [Portada](docs/index.es.html), [estilos](docs/autopsia.css), [radiografía](docs/xray.js) y [laboratorio](docs/clinic.js). La web usa ejemplos y simulaciones. En escritorio, los datos deben proceder del proyecto abierto.
- **Límite** — Conservar comandos, formato de configuración, informes JSON, archivos de referencia existentes y códigos de salida de CI. Mantener español e inglés y funcionamiento local. Dejar para otra fase el editor de código completo, las correcciones automáticas, la extensión de VS Code y la distribución en nuevas plataformas.

## 1. Diseño · Llevar la identidad de la web al producto

### 1.1 Sistema visual y navegación

- [ ] Inventariar los estados actuales de bienvenida, análisis, proyecto, configuración, diagnóstico y grafo. Guardar capturas antes de tocar estilos.
- [ ] Definir variables semánticas de superficie, texto, foco, selección, error, aviso y éxito en `desktop/src/renderer/src/styles.css`. Tomar como referencia el fondo carbón `#0c0b0c`, el texto marfil `#e6e1de` y el rojo `#ff3152`. Mantener tema claro con colores adaptados. Diferenciar los estados mediante icono y texto además del color.
- [ ] Usar Anton para marca y títulos breves, Space Mono para rutas, comandos y cifras, e Inter Tight para lectura extensa. Empaquetar fuentes y licencias localmente. Reservar el corazón, el pulso y el lema para la bienvenida. Evitar texturas detrás del código.
- [ ] Aplicar primero a `views/Welcome.tsx`, `components/Sidebar.tsx` y `components/CaseHeader.tsx` dentro de `desktop/src/renderer/src/`. Mantener visible la acción «Abrir proyecto» y conservar la apertura por arrastre.
- [ ] Actualizar `lib/i18n.ts`, guías y recorrido inicial. Conservar nombres técnicos, reglas y comandos para que los resultados sean fáciles de buscar.

### 1.2 Recorrido del diagnóstico

| Vista | Pregunta del usuario | Comportamiento esperado |
| --- | --- | --- |
| Signos vitales · Proyecto | ¿Qué parte del proyecto se revisó? | Mostrar cobertura, archivos por capa, hallazgos nuevos y tolerados. Al elegir una capa, filtrar los resultados. |
| Diagnóstico · Hallazgos | ¿Qué regla se rompió? | Mostrar archivo, línea, regla, severidad, fragmento y explicación. Distinguir un dato ausente de un valor cero. |
| Radiografía · Dependencias | ¿Quién depende de este archivo? | Resaltar entradas, salidas, ciclos y relaciones prohibidas. Sincronizar selección con el panel de detalle. |
| Tratamiento · Recomendación | ¿Cómo lo corrijo? | Proponer un cambio concreto, permitir copiar el contexto y volver a analizar. Nunca modificar código sin una acción explícita. |
| Evolución · Comparación | ¿Qué cambió? | Comparar dos análisis y separar resueltos, persistentes y nuevos. Mantener la comparación independiente del baseline de CI. |

- [ ] En `views/ProjectView.tsx`, `ScanStatus.tsx`, `Doctor.tsx`, `Findings.tsx` y `Config.tsx`, cubrir carga, proyecto sin configuración, error recuperable, análisis incompleto, cero hallazgos y resultados filtrados. Ofrecer una acción útil en cada estado.
- [ ] Conservar selección y filtros al cambiar de vista o repetir el análisis. Si desaparece el archivo seleccionado, indicarlo y limpiar el detalle anterior.
- [ ] Adaptar `src/presentation/viewer/styles.ts` y `src/presentation/viewer/client/` al mismo lenguaje visual. El informe exportado debe abrir sin servidor, red ni fuentes remotas.

### 1.3 Radiografía 3D y accesibilidad

- [ ] Partir del modelo real en `graph/model.ts` y de la vista `views/Graph.tsx`. Mantener el grafo 2D como vista inicial y añadir 3D opcional sobre los mismos nodos, filtros y aristas. Sustituir las posiciones fijas del ejemplo por una distribución determinista por capa.
- [ ] Incorporar giro, pausa, zoom, centrar, búsqueda y selección por teclado. Al seleccionar un nodo, mostrar sus relaciones en `graph/FileCard.tsx`. Ofrecer una lista equivalente cuando el lienzo no esté disponible.
- [ ] Agrupar por capa los grafos grandes y expandir bajo demanda. Limitar el giro a 30 fotogramas por segundo, detenerlo al ocultar la vista y liberar eventos y recursos al cerrar el proyecto.
- [ ] Sonidos opcionales, apagados por defecto en escritorio y con preferencia persistente. Respetar movimiento reducido, foco visible, contraste de texto normal de al menos 4.5:1 y navegación completa sin ratón.

**Aceptación del diseño.** En 1280 × 800 y 1440 × 900, con ambos temas e idiomas, abrir el proyecto de ejemplo, localizar el ciclo, cambiar entre 2D y 3D y regresar al hallazgo sin perder selección. Verificar también zoom de interfaz al 200 %, rutas largas, análisis incompleto y apertura del informe sin conexión. Adjuntar capturas y una grabación breve.

## 2. Motor interno · Precisión, rendimiento y estabilidad

### 2.1 Medir antes de optimizar

- [ ] Usar `src/application/scan.ts` como punto común de CLI y escritorio. Añadir medición optativa de inventario, carga de TypeScript, resolución de imports, extracción de hechos, reglas y generación del informe. Mantener la telemetría local y fuera de la salida JSON normal.
- [ ] Medir duración total, memoria máxima del proceso, archivos incluidos y excluidos, dependencias resueltas y pendientes, cobertura y hallazgos. Separar arranque en frío y reanálisis en modo observación.
- [ ] Tomar [benchmark.cjs](docs/benchmark.cjs) como punto de partida. Adaptarlo para aceptar la CLI compilada localmente, además de la versión publicada que instala actualmente. Comparar base y candidata sobre las mismas revisiones de Autopsia y Zustand, misma configuración, Node y equipo. Ejecutar en serie, con una pasada de calentamiento y diez mediciones por variante. Guardar resultados crudos, mediana y máximo.
- [ ] Añadir un escenario con reglas de varias capas y otro con ediciones repetidas. El benchmark de una sola capa de la web sirve para medir carga y resolución, pero no cubre el coste de todas las reglas.

### 2.2 Corregir diagnósticos antes de acelerar el escaneo

- [ ] Crear una matriz de casos válidos, inválidos y ambiguos para React Native, Expo, React web y proyectos mixtos JS/TS. Por cada falso positivo corregido, añadir un caso que siga detectando el problema real.
- [ ] En `src/infrastructure/imports/` y `tsconfig.ts`, comprobar alias, reexportaciones, imports solo de tipos, rutas en Windows y configuraciones heredadas. Un alias interno sin resolver debe quedar pendiente. Verificar que un import solo de tipos no cree un ciclo de ejecución.
- [ ] Revisar `src/infrastructure/checks/memory-leaks.ts`, `lists.ts`, `render-cost.ts` y `react-hooks.ts`. Probar intervalos con limpieza correcta, identificador equivocado, efectos anidados y patrones exclusivos de móvil dentro de monorepos. Distinguir riesgo estático de consumo medido.
- [ ] Centralizar la evidencia de cada hallazgo en el dominio y las traducciones en `src/shared/i18n/`. Conservar identificadores estables entre idiomas. Evitar que la interfaz recalcule severidades o porcentajes.
- [ ] Verificar `src/domain/baseline.ts`, `comparison.ts` y `coverage.ts`. Un análisis incompleto nunca debe presentarse como proyecto sano. En modo estricto debe mantenerse el bloqueo de CI.

### 2.3 Reducir el trabajo repetido

- [ ] Perfilar `src/infrastructure/scanner.ts`. Hoy carga patrones amplios de TypeScript antes de filtrar exclusiones y consulta el inventario para JavaScript. Probar un inventario compartido con `source-files.ts` antes de crear los archivos de ts-morph. Conservar la resolución semántica de tipos y dependencias necesarias.
- [ ] Medir los recorridos del árbol sintáctico en `quality.ts` y `checks/`. Compartir hechos por archivo donde el perfil demuestre coste repetido. Comparar resultados normalizados después de cada cambio.
- [ ] En `watcher.ts`, sustituir el último nombre recibido por un conjunto de rutas modificadas durante los 200 ms de espera. Serializar análisis y acumular nuevos cambios mientras haya uno activo. Probar guardados simultáneos, renombrados y borrados.
- [ ] Prototipar caché en memoria por sesión para archivos sin cambios. Invalidar dependientes cuando cambien exportaciones o resolución. Recalcular ciclos, duplicados y métricas globales. Ante cambios de configuración, plataforma, inventario incierto o pérdida de eventos, ejecutar análisis completo.
- [ ] Mantener una vía de escaneo completo para comprobar paridad y desactivar la caché si hay diferencias. Liberar la sesión al cambiar de proyecto. En escritorio, ignorar respuestas de análisis anteriores que lleguen tarde.

**Metas propuestas para aprobar el motor.** Cero diferencias sin justificar frente al análisis completo. Reducir al menos 25 % la mediana del reanálisis de un archivo frente al modo observación inicial. No superar en más de 10 % la mediana del escaneo completo ni el pico de memoria de referencia. Repetir 30 ediciones y verificar que la memoria se estabilice. Si no se demuestra mejora, mantener la optimización desactivada y documentar el resultado.

## 3. Orden de ejecución y cierre

| Entrega | Alcance | Evidencia para avanzar |
| --- | --- | --- |
| PR 1 | Capturas, contrato de resultados, casos de regresión y medición inicial | Base reproducible antes de cambiar comportamiento |
| PR 2 | Identidad, navegación, estados y traducciones | Flujo completo con teclado en ambos temas |
| PR 3 | Precisión de reglas, cobertura y compatibilidad | Casos positivos y negativos, resultados equivalentes en CLI y escritorio |
| PR 4 | Inventario, observación y caché experimental | Comparativa de tiempo, memoria y paridad después de cada edición |
| PR 5 | Radiografía 3D, informe offline y validación integral | Selección sincronizada, pruebas de accesibilidad y revisión de recursos |

### Verificación final

Ejecutar desde la raíz de la revisión objetivo con sus dependencias instaladas.

```bash
npm run build
npm test
npm run test:package
npm run scan:self
npm --prefix desktop run typecheck
npm --prefix desktop run build
```

- [ ] En una copia temporal de `fixtures/sample-app`, contrastar la salida inicial con [el recorrido documentado](docs/before-after.md). La referencia de la web tiene 8 archivos y 5 hallazgos. Tras romper el ciclo quedan 4, con 1 resuelto y 0 nuevos. Si la revisión objetivo difiere, identificar la regla responsable antes de fijar las expectativas.
- [ ] Guardar un baseline en la copia, introducir una infracción nueva y verificar que CI falle. Corregirla y confirmar que CI pase sin regenerar la referencia.
- [ ] Ejecutar el flujo manual de escritorio y del informe HTML con el mismo proyecto. Adjuntar las mediciones y registrar cualquier diferencia aceptada, su motivo y la prueba que la protege.

**Primer paso de la próxima sesión.** Confirmar la rama de integración, preservar el trabajo web local y preparar la PR 1. No mezclar cambios de reglas con cambios visuales en la misma revisión.
