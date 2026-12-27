# CI con GitHub Actions

[English](ci.md) · Español

En cada pull request, Autopsia compara tu rama con la de destino y solo cuenta lo que tú añades. Si aparece un error nuevo, la revisión falla y lo señala en su línea. Lo que ya estaba sigue a la vista, pero no molesta.

## Lo más rápido

```bash
npx github:SanBenito12/Autopsia setup-ci
```

Crea `.github/workflows/autopsia.yml` con tus ramas (`development`, `staging`, `main`…), tu instalador (npm, pnpm, yarn o Bun) y tu versión de Node. Con `--dry-run` lo enseña sin escribirlo.

## Escribirlo a mano

```yaml
name: Autopsia
on:
  pull_request:
  push:
    branches: [main]
jobs:
  autopsia:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - name: Revisar el proyecto
        run: npx --yes github:SanBenito12/Autopsia ci --format github --lang es --html autopsia-report.html
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: autopsia-report
          path: autopsia-report.html
```

`fetch-depth: 0` trae la historia completa: sin ella no se puede comparar con la rama de destino y se cuentan todos los problemas. Fuera de un pull request, indica la rama con `--base main`.

Para que una actualización no cambie el resultado sin avisar, fija un commit: `github:SanBenito12/Autopsia#` seguido de su identificador. `if: always()` guarda el informe también cuando la revisión falla, que es cuando más lo quieres ver. Si tu tsconfig hereda de un paquete, instala las dependencias antes.

## Proyectos con deuda

1. En tu equipo, una sola vez, crea la configuración y acepta lo que hay:

   ```bash
   npx github:SanBenito12/Autopsia init
   npx github:SanBenito12/Autopsia accept
   ```

2. Sube `autopsia.config.json` y `autopsia-baseline.json`.
3. Cuando arregles algo, ejecuta `accept` otra vez en el mismo pull request, para que no pueda volver.

El archivo debería encoger con el tiempo. Si un cambio lo hace crecer, es una decisión que el equipo debería comentar. Nunca ejecutes `accept` dentro de CI: aceptaría los errores nuevos.

## Hallazgos en la pestaña Security

Con el formato SARIF, GitHub guarda el historial de cada hallazgo en *Security → Code scanning*. Es gratis en repositorios públicos.

```yaml
permissions:
  contents: read
  security-events: write
steps:
  - uses: actions/checkout@v4
  - run: npx --yes github:SanBenito12/Autopsia ci --format sarif > autopsia.sarif
  - uses: github/codeql-action/upload-sarif@v4
    if: always()
    with:
      sarif_file: autopsia.sarif
```

## Antes de publicar

`ci` responde si un cambio empeora el proyecto. Para saber si la versión está lista, con tus tests y tu compilación, usa `ready` en la rama que publicas:

```yaml
- run: npm ci
- run: npx --yes github:SanBenito12/Autopsia ready --lang es
```

Y en tu equipo, [`autopsia release`](publish.es.md#release) te dice qué falta para pasar de una rama a otra.

## Qué hace fallar la revisión

- Errores nuevos.
- Un análisis incompleto, si tu configuración tiene `strict: true`: archivos sin capa, imports que no se encuentran o un tsconfig que no carga.

Los avisos no la hacen fallar. Para ponerles un límite usa `--max-warnings 0`. Los códigos de salida están en [Comandos](commands.es.md#códigos-de-salida).

## Validar un cambio en Autopsia

Si contribuyes al proyecto, usa Node 22 o 24: `npm ci`, `npm test`, `npm run scan:self`, `npm run build`, `npm run test:package` y `npm run docs:check`.
