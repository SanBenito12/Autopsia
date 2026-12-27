# App de escritorio

[English](desktop.md) · Español

La misma revisión que en la terminal, en una ventana. Está en español e inglés, y en claro y oscuro según tu sistema.

## Descargar

| Tu equipo | Archivo |
|---|---|
| Mac con chip Apple (M1 o posterior) | `Autopsia-0.1.0-arm64.dmg` |
| Mac con procesador Intel | `Autopsia-0.1.0.dmg` |
| Linux de 64 bits | `Autopsia-0.8.0.AppImage`, con la próxima versión |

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
chmod +x Autopsia-0.8.0.AppImage
./Autopsia-0.8.0.AppImage
```

Si tu distribución no trae FUSE, añade `--appimage-extract-and-run` al final.

## Usarla

1. Pulsa **Abrir proyecto** o arrastra la carpeta a la ventana.
2. Si el proyecto no tiene configuración, la app te propone una y la revisas antes de guardarla.
3. **Diagnóstico** lista los hallazgos con el código que los causa. Desde ahí abres el archivo en tu editor o copias el contexto para pedirle ayuda a una IA.
4. **Radiografía** dibuja el grafo por capas.
5. **Vigilar cambios** repite la revisión cada vez que guardas.

La app lee tu proyecto en tu equipo. Solo escribe si guardas una configuración, aceptas hallazgos o exportas un reporte.
