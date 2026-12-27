# PR 3 · Precisión del diagnóstico

La [matriz reproducible](../../../tests/precision-matrix.cjs) evalúa nueve pares de fragmentos aislados. Cada par tiene un control válido y un caso de riesgo. Se comprueba únicamente la señal indicada para ese par.

| Revisión | Avisos incorrectos en 9 controles | Riesgos detectados de 9 |
| --- | ---: | ---: |
| PR 2 · `af90010` | 7 | 4 |
| PR 3 | 0 | 9 |

Estos ejemplos se eligieron para reproducir errores concretos. Los resultados no estiman la tasa de falsos positivos en repositorios reales ni el consumo de memoria o la velocidad de renderizado.

## Cambios que afectan al diagnóstico

- **Temporizadores y suscripciones.** El motor relaciona cada identificador con su declaración. Distingue variables del mismo nombre, referencias `ref.current`, comentarios, efectos anidados y limpiezas devueltas o delegadas a una función local. Comprueba el evento y el manejador al retirar listeners.
- **React.** Una llamada con prefijo `set` ya no basta para diagnosticar un posible bucle. La comprobación identifica el segundo elemento de `useState` o `useReducer` y separa las actualizaciones condicionales de las que ocurren en cada ejecución.
- **Render y plataforma.** Se distinguen los cálculos de un evento de los que se ejecutan directamente al renderizar. Las reglas de listas y animaciones móviles se omiten para paquetes identificados como web o Node. En plataformas desconocidas siguen activas. Una opción aportada por spread puede contener `useNativeDriver`.
- **Dependencias.** Las pruebas cubren alias heredados, reexportaciones, ciclos solo de tipos y rutas Windows. Un import interno pendiente impide verificar el proyecto aunque todos los archivos tengan capa.
- **Compatibilidad.** La evidencia de archivos afectados procede del dominio. Cada archivo se cuenta una vez, incluyendo deuda tolerada. Se conserva el formato del baseline v1 y el texto canónico de los informes. Si hay metadatos de diagnóstico, se usan para comparar resultados traducidos. Los informes antiguos sin metadatos mantienen su texto original.

**Límites.** El análisis estático no demuestra que cada rama de ejecución libere el recurso. Las limpiezas indirectas con varios niveles de llamadas, los alias complejos y las abstracciones de hooks propias pueden requerir revisión manual. La detección de actualizaciones de React exige una vinculación reconocible y puede omitir setters recibidos por props.

## Escritorio

[Icono vectorial](../../../desktop/build/icon.svg) · [Diagnóstico](diagnostico.png) · [Resumen plegado](detalle.png) · [Tema claro en ventana mínima](compacto.png)

Las flechas del detalle recorren los resultados filtrados. El control junto a la vigilancia permite plegar los signos vitales. Las capas sin archivos o con análisis incompleto muestran un guion en lugar de una puntuación. La interfaz distingue un riesgo estático de una medición en ejecución.

## Reproducción

Desde la raíz con las dependencias instaladas, se puede contrastar la misma matriz en dos revisiones sin cambiar de rama.

```bash
tmp=$(mktemp -d)
git archive af90010 src tsconfig.json package.json | tar -x -C "$tmp"
ln -s "$PWD/node_modules" "$tmp/node_modules"
mkdir -p "$tmp/tests"
cp tests/precision-matrix.cjs "$tmp/tests/"
node --import tsx "$tmp/tests/precision-matrix.cjs"
node --import tsx tests/precision-matrix.cjs
npm run build
npm test -- --maxWorkers=1
node scripts/fase1/ci-contract.cjs
npm run test:package
npm run scan:self
npm --prefix desktop run typecheck
npm --prefix desktop run build
```

El [recorrido de escritorio](../pr2/README.md#verificación) usa Chromium con el motor compilado y el puente IPC simulado. Comprueba la navegación, las puntuaciones por capa y los estados incompletos en ambos temas. El paquete para macOS usa el ICNS con variantes de 16 a 1024 píxeles. Queda pendiente validar su apariencia en el Dock de macOS.
