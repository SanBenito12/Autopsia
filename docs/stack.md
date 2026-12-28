# Your stack

English · [Español](stack.es.md)

Autopsia recognizes what your project is built with from its `package.json` and folders, says so at the top ("NestJS 11, Prisma 6 and Redis 5") and checks each technology with its own rules. A website gets no React Native advice, and a backend gets none about React. It also tells you what you already do well, with the evidence.

## React Native and Expo

- Text outside `<Text>`, and buttons that do nothing or lead to screens that do not exist.
- Camera, location, Bluetooth and other permissions missing from `AndroidManifest.xml` or `Info.plist`.
- Memory: timers, subscriptions and animations that stay alive after leaving the screen.
- Smoothness: long lists inside a `ScrollView`, animations without `useNativeDriver` and work repeated on every render. This comes from reading the code; to measure it, try the app on a phone.
- Before publishing: debug signing, a debuggable build, `localhost` in the code and `PrivacyInfo.xcprivacy` on iOS.

## Next.js

- Server code that reaches the browser, and variables that are `undefined` there.
- Secrets with the `NEXT_PUBLIC_` prefix.
- Server actions that change data without checking who is calling.
- Async client components, which React cannot show.

## Astro

It reads `.astro` files: their imports, their HTML and their islands.

- Interactive components without `client:*`: they are shown but do not respond.
- Pages that load every island with `client:load`.
- Unsanitized HTML in `set:html` and private variables in the browser.

## NestJS

It follows controllers, modules, guards and DTOs, with the global prefix and version of each route.

- Routes that change data without a guard. The ones with `@Public()` are not reported.
- Request bodies without validation, and DTO fields without any rule.
- Controllers no module registers and routes hidden by another: `@Get('me')` after `@Get(':id')` never runs.

## Hono and Express

- Routes that are open, not validated or registered before the middleware that should cover them.
- Responses without `await` and routes hidden by another one.
- What you promise in your [contracts](recipes/hono.md).

## The app and its backend

If the app and the API are in the same repository, or you say where it is with [`backend`](configuration.md#backend), Autopsia checks that every route the app calls exists and accepts that method. It follows the functions that wrap `fetch` or axios.

## Everything else

React, Vite, TanStack, Zustand, Prisma, Drizzle, Supabase and any TypeScript or JavaScript project get the general rules: layers, cycles, bugs, security and tests that check nothing.

`.vue` and `.svelte` files are not read. If your project has them, the result is "Not checked": nobody can call ready something that was not reviewed.
