# PR 2 · Autopsia de escritorio

La bienvenida recupera el corazón de la web, el electrocardiograma y el lema. Los temas siguen la apariencia del sistema. El renderer empaqueta Anton, Space Mono e Inter Tight con sus licencias. El modo de movimiento reducido detiene el latido y el trazado.

| Vista | Tema oscuro | Tema claro |
| --- | --- | --- |
| Bienvenida | [Oscuro](oscuro/01-bienvenida.png) | [Claro](claro/01-bienvenida.png) |
| Diagnóstico | [Oscuro](oscuro/03-hallazgos.png) | [Claro](claro/03-hallazgos.png) |
| Radiografía 2D | [Oscuro](oscuro/04-grafo.png) | [Claro](claro/04-grafo.png) |
| Ventana mínima de 960 × 620 | [Oscuro](oscuro/08-compact.png) | [Claro](claro/08-compact.png) |

## Recorrido

1. Abre una carpeta o arrástrala a la ventana. Si falta configuración, revisa la vista previa antes de crearla.
2. En **Signos vitales**, comprueba los archivos y la cobertura. Un aviso de análisis incompleto requiere revisar el **Chequeo técnico**, incluso con cobertura del 100 %.
3. Selecciona una capa para filtrar **Diagnóstico**. Busca por regla, mensaje o ruta. En el ejemplo, elige `presentation` y busca `circular-deps`. El detalle muestra el ciclo y su tratamiento.
4. Con foco en una pestaña, usa ← y →. En **Radiografía**, busca `helperA` y pulsa Intro para abrir la ficha. Vuelve al diagnóstico y repite el análisis. Se conservan la búsqueda y la selección si el hallazgo sigue presente.
5. Usa **Comparar con reporte** para revisar la evolución. Una nueva ejecución invalida esa comparación. Aceptar deuda es una acción distinta en **Configuración**.
6. Pulsa la marca Autopsia para volver al inicio. Se detiene la vigilancia y el proyecto continúa en recientes.

## Verificación

Con las [dependencias de la primera entrega](../README.md#reproducción-desde-la-raíz) y Playwright instalado en la carpeta temporal, ejecutar desde la raíz.

```bash
npm run build
npm --prefix desktop run typecheck
npm --prefix desktop run build
npm test -- --maxWorkers=1 tests/self-audit.test.ts tests/phase1-contract.test.ts
npm run scan:self
NODE_PATH="$tmp/node_modules" THEME=dark node scripts/fase1/capture.cjs "$tmp/oscuro"
NODE_PATH="$tmp/node_modules" THEME=light node scripts/fase1/capture.cjs "$tmp/claro"
```

El [recorrido automatizado](../../../scripts/fase1/capture.cjs) compara la CLI y el motor de escritorio, recorre el renderer con teclado en Chromium y comprueba los filtros, el reanálisis, la búsqueda en el grafo, la limpieza de selecciones obsoletas, el cambio de idioma y la vuelta al inicio. Los casos de error, análisis incompleto, cero hallazgos y configuración ausente se simulan en el puente IPC. Las capturas usan el resultado real de sample-app.

Quedan por validar en macOS el diálogo nativo, el arrastre desde Finder y los atajos del menú. La radiografía 3D y la adaptación del HTML exportado corresponden a la PR 5.
