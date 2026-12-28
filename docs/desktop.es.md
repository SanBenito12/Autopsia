# App de escritorio

[English](desktop.md) · Español

La misma revisión que en la terminal, en una ventana. Está en español e inglés, y en claro y oscuro según tu sistema.

## Descargar

| Tu equipo | Archivo |
|---|---|
| Mac con chip Apple (M1 o posterior) | `Autopsia-0.9.0-arm64.dmg` |
| Mac con procesador Intel | `Autopsia-0.9.0.dmg` |
| Linux de 64 bits | `Autopsia-0.9.0.AppImage` |

Están en la [última versión publicada en GitHub](https://github.com/SanBenito12/Autopsia/releases/latest). Todavía no hay versión para Windows; ahí puedes usar [la terminal](commands.es.md).

¿No sabes qué Mac tienes? Menú Apple → **Acerca de esta Mac**.

## Instalar en Mac

1. Abre el `.dmg` y arrastra **Autopsia** a **Aplicaciones**.
2. Ábrela. La primera vez macOS la bloquea: ve a **Ajustes del Sistema → Privacidad y seguridad** y pulsa **Abrir de todos modos**.

La app aún no está firmada con un certificado de Apple y por eso macOS avisa. Si dice que «está dañada», no lo está: es el bloqueo de archivos descargados. Ejecuta esto y ábrela de nuevo:

```bash
xattr -cr /Applications/Autopsia.app
```

## Instalar en Linux

```bash
chmod +x Autopsia-0.9.0.AppImage
./Autopsia-0.9.0.AppImage
```

Si tu distribución no trae FUSE, añade `--appimage-extract-and-run` al final.

## Usarla

1. Pulsa **Abrir proyecto** o arrastra la carpeta a la ventana.
2. **Resumen** contesta si puedes publicar y qué arreglar primero. **Comprobar todo** corre además tus tipos, lint, tests y compilación, y es lo único que puede decir «Listo para producción».
3. **Hallazgos** pone arriba lo que impide publicar. Cada uno dice qué pasa, dónde y cómo se arregla. Desde ahí abres el archivo en tu editor o copias el contexto para pedirle ayuda a una IA; si el código contiene un secreto, no se copia.
4. **Publicar** compara tu rama con la de producción y te da [los pasos en orden](publish.es.md#release). Solo lee.
5. **Mapa** dibuja tus archivos por capas y los imports que no deberían estar.
6. En **Ajustes** eliges tus capas. En el menú **⋯** están el informe web, comparar con un reporte anterior y **Analizar al guardar**.

La lista de la izquierda recuerda tus proyectos y cómo quedó cada uno. Todo se puede usar con el teclado, y el texto se amplía con Ctrl y + (⌘ y + en Mac).

La app lee tu proyecto en tu equipo. Solo escribe si guardas una configuración, aceptas hallazgos o exportas un reporte.
