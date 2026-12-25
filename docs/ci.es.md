[English](ci.md) · Español

> Guía de la 0.6.0 local, aún sin publicar. [Instalación local y migración](migration-0.6.es.md).

# Autopsia en CI (GitHub Actions)

La idea: cada PR corre `autopsia scan --ci`. Si alguien introduce una violación **nueva** de arquitectura, el build falla con el reporte completo en los logs. Las violaciones ya toleradas en el baseline no molestan.

## Receta mínima

`.github/workflows/architecture.yml`:

```yaml
name: Arquitectura

on:
  pull_request:
  push:
    branches: [main]

jobs:
  autopsia:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22

      - name: Auditar arquitectura
        run: npx autopsia-rn@0.6.0 --lang es scan . --ci
```

Eso es todo. Requisitos: `autopsia.config.json` commiteado (lo genera `npx autopsia-rn@0.6.0 --lang es init`) y, si tu proyecto es legacy, `autopsia-baseline.json` también commiteado.

## Flujo con baseline (proyectos con deuda)

1. **Una sola vez, en local:**

   ```bash
   npx autopsia-rn@0.6.0 --lang es init
   npx autopsia-rn@0.6.0 --lang es scan . --update-baseline
   git add autopsia.config.json autopsia-baseline.json
   git commit -m "chore: adoptar autopsia con baseline"
   ```

2. **En CI** corre el workflow de arriba tal cual. `scan` encuentra el baseline en la raíz y:
   - violaciones viejas → toleradas, exit 0 ✅
   - violación nueva en el PR → reporte en rojo, exit 1 ❌

3. **Cuando pagues deuda**, regenera el baseline en el mismo PR que arregla las violaciones:

   ```bash
   npx autopsia-rn@0.6.0 --lang es scan . --update-baseline
   git add autopsia-baseline.json
   ```

   Así lo arreglado ya no puede regresar. El baseline solo debería **encoger** con el tiempo — si un PR lo hace crecer, eso es una decisión de arquitectura que el review debería discutir.

## Extras útiles

**Subir el visor HTML como artifact del build:**

```yaml
      - name: Auditar arquitectura
        run: npx autopsia-rn@0.6.0 --lang es scan . --ci --html autopsia-report.html

      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: autopsia-report
          path: autopsia-report.html
```

(`if: always()` sube el reporte también cuando el scan falla — que es justo cuando más lo quieres ver.)

**Fijar la versión** para builds reproducibles:

```yaml
        run: npx autopsia-rn@0.6.0 scan . --ci
```

**Proyecto con path aliases** y tsconfig no estándar:

```yaml
        run: npx autopsia-rn@0.6.0 --lang es scan . --ci --tsconfig ./tsconfig.app.json
```

## Códigos de salida y comparación (v0.4)

- `0`: scan permitido; sin errores nuevos en CI y, si `strict` está activo, análisis completo.
- `1`: `--ci` detecta errores nuevos o análisis incompleto con `strict: true`. Esto incluye scans vacíos e imports calculados no analizables. Los warnings solos no fallan CI.
- `2`: configuración inválida, rutas requeridas ausentes o reporte de comparación inválido.

`--compare anterior.json` muestra deuda nueva/resuelta/persistente sin sustituir el baseline ni cambiar estos códigos. El reporte anterior se lee antes de escribir la salida, por lo que puedes usar la misma ruta para entrada y salida. La comparación incluye deuda tolerada y excluye violaciones suprimidas. Conserva la misma configuración para comparar refactorizaciones.

## Verificación del paquete para mantenedores

Con Node 22/24: `npm ci`, `npm run scan:self` (Autopsia analiza su propio código), `npm run build`, `npm test` y `npm run test:package`. La última orden empaqueta e instala en un directorio temporal, ejecuta la CLI instalada y comprueba el HTML sin scripts externos. Puede necesitar red para resolver dependencias. El workflow repite la verificación en Linux, Windows y macOS y comprueba la CLI compilada con Node 18.

## Idioma y alcance

La salida predeterminada está en inglés. Usa `--lang es` antes o después de `scan` o `init` para mostrar español, incluido el HTML. El JSON y baseline v1 mantienen sus mensajes canónicos en español para conservar compatibilidad; los metadatos `diagnostic` son opcionales. Los reportes antiguos sin ellos muestran su texto original.

Autopsia comprueba dependencias y patrones de código contra reglas configuradas. Es análisis estático: no certifica toda la arquitectura ni demuestra que no haya bugs. Los imports exclusivamente de tipos se excluyen de las reglas de dependencias, salvo en [`domain-purity`](rules.es.md#domain-purity).

## Preparación y migración a 0.6

Ejecuta `doctor` al configurar el proyecto; usa `scan --ci` como control de cambios. `doctor` no evalúa las reglas de dependencias y no sustituye al scan.

Los fallos de carga de `tsconfig` y su cadena `extends` ahora se registran como `tsconfig-error` y provocan salida 1 en CI estricto, incluso con baseline. Instala las dependencias declaradas y corrige rutas/sintaxis. No se incorporan los errores generales del typecheck como violaciones arquitectónicas. `scan` sin `--ci` conserva salida 0 cuando consigue producir el reporte, aunque la cobertura sea incompleta.

Se conservan baselines v1 y JSON canónico. Imports usados únicamente como tipos pueden dejar de producir hallazgos; las ocurrencias adicionales de violaciones que persisten siguen detectándose. No regeneres automáticamente el baseline. [Migración completa](migration-0.6.es.md).
