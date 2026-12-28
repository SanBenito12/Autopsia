# Tus tecnologías

[English](stack.md) · Español

Autopsia reconoce con qué está hecho tu proyecto por su `package.json` y sus carpetas, lo dice al principio («NestJS 11, Prisma 6 y Redis 5») y revisa cada tecnología con sus propias reglas. Una web no recibe consejos de React Native, ni un backend, de React. También te dice lo que ya haces bien, con la prueba.

## React Native y Expo

- Texto fuera de `<Text>`, botones que no hacen nada o que llevan a pantallas que no existen.
- Permisos de cámara, ubicación, Bluetooth y otros que faltan en `AndroidManifest.xml` o `Info.plist`.
- Memoria: temporizadores, suscripciones y animaciones que siguen vivos al salir de la pantalla.
- Fluidez: listas largas dentro de un `ScrollView`, animaciones sin `useNativeDriver` y trabajo repetido en cada render. Se deduce del código; para medirla, prueba la app en un teléfono.
- Antes de publicar: firma de desarrollo, versión que se puede depurar, `localhost` en el código y `PrivacyInfo.xcprivacy` en iOS.

## Next.js

- Código de servidor que llega al navegador, y variables que allí valen `undefined`.
- Secretos con el prefijo `NEXT_PUBLIC_`.
- Acciones de servidor que cambian datos sin comprobar quién llama.
- Componentes de cliente asíncronos, que React no puede mostrar.

## Astro

Lee los archivos `.astro`: sus imports, su HTML y sus islas.

- Componentes interactivos sin `client:*`: se ven, pero no responden.
- Páginas que cargan todas sus islas con `client:load`.
- HTML sin limpiar en `set:html` y variables privadas en el navegador.

## NestJS

Sigue controladores, módulos, guards y DTOs, con el prefijo global y las versiones de cada ruta.

- Rutas que cambian datos sin un guard. Las que llevan `@Public()` no se avisan.
- Cuerpos sin validar, y campos de un DTO sin ninguna regla.
- Controladores que ningún módulo registra y rutas tapadas por otra: `@Get('me')` después de `@Get(':id')` nunca se ejecuta.

## Hono y Express

- Rutas abiertas, sin validar o registradas antes que el middleware que debía cubrirlas.
- Respuestas sin `await` y rutas tapadas por otra.
- Lo que prometes en tus [contratos](recipes/hono.es.md).

## La app y su backend

Si la app y la API están en el mismo repositorio, o indicas dónde está con [`backend`](configuration.es.md#backend), Autopsia comprueba que cada ruta que llama la app existe y acepta ese método. Sigue las funciones que envuelven a `fetch` o axios.

## Todo lo demás

React, Vite, TanStack, Zustand, Prisma, Drizzle, Supabase y cualquier proyecto de TypeScript o JavaScript reciben las reglas generales: capas, ciclos, bugs, seguridad y tests que no comprueban nada.

Los archivos `.vue` y `.svelte` no se leen. Si tu proyecto los tiene, el resultado es «Sin comprobar»: no se puede decir «Listo» de algo que nadie revisó.
