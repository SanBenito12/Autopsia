# Reglas

[English](rules.md) · Español

Autopsia comprueba arquitectura, bugs frecuentes, seguridad y clean code. Para cada regla: qué detecta, un ejemplo de código que la rompe, el fix, por qué importa en una app real, y cómo ignorarla cuando hay una razón legítima.

Todas se configuran por proyecto en la sección `"rules"` del config:

```json
"rules": {
  "dependency-direction": "error",   // falla --ci (default)
  "direct-data-access": "error",
  "forbidden-external": "warning",   // se reporta en amarillo, no falla
  "circular-deps": "off"             // no corre
}
```

Los imports `import type { … }` **no cuentan** para las reglas de dependencias, porque solo existen en tiempo de compilación. La excepción es [`domain-purity`](#domain-purity): en el dominio, un tipo ajeno también acopla el diseño. Los barrels (`index.ts`) se resuelven al archivo real, así que re-exportar una violación no la "lava".

## Cuánta certeza tiene cada hallazgo

No todos los avisos pesan igual, así que cada uno lleva su certeza:

| Certeza | Ejemplo | Efecto |
|---|---|---|
| Confirmado | Un botón sin acción, un hook después de un `return` | Impide publicar |
| Probable | Un `fetch` que no mira `res.ok` | Frena el «Listo» hasta que lo arregles o [lo aceptes](publish.es.md#qué-impide-publicar) |
| Sugerencia | Una función demasiado larga | Puede esperar |

Aunque pongas una regla en `"error"`, solo falla con lo confirmado: lo dudoso baja a aviso. Las excepciones son las reglas de estilo, como `clean-code` o `component-size`, y los ciclos cuando declaraste capas: ahí manda tu configuración.

## dependency-direction

**Qué detecta:** una capa importando de una capa que no está en su lista `allowedDependencies`. El caso clásico: la UI saltándose el dominio para hablar directo con la capa de datos.

**Malo** — la pantalla importa el repositorio directamente:

```tsx
// src/presentation/screens/HomeScreen.tsx
import { EventRepository } from '../../data/repositories/EventRepository';

export function HomeScreen() {
  const repo = new EventRepository();        // presentation → data ✖
  // ...
}
```

**Bueno** — la pantalla habla con un caso de uso del dominio, y es el caso de uso quien recibe el repositorio:

```tsx
// src/presentation/screens/HomeScreen.tsx
import { GetEventsUseCase } from '../../domain/usecases/GetEventsUseCase';

export function HomeScreen({ getEvents }: { getEvents: GetEventsUseCase }) {
  // presentation → domain ✔
}
```

**Por qué importa:** cuando la UI conoce los repositorios, cada cambio en la capa de datos (nueva API, cambiar Supabase por otra cosa, agregar caché) obliga a tocar pantallas. Con la dirección correcta, ese cambio se queda en `data` y la UI ni se entera. También es lo que te permite testear un caso de uso con un repositorio falso en memoria.

**Cómo ignorarla legítimamente:** durante una migración por etapas puede haber imports que aún no puedes romper:

```ts
// autopsia-ignore-next-line dependency-direction -- migración a usecases en curso, ticket ARQ-12
import { EventRepository } from '../../data/repositories/EventRepository';
```

### Casos frecuentes: logging y utilidades transversales

Tarde o temprano una pantalla necesita el logger (o analytics, o feature flags) que vive en `infrastructure`, y esta regla lo marca. Es la duda más común al adoptar la herramienta — y tiene tres salidas válidas:

**Malo** — cada pantalla importa la implementación directamente:

```tsx
// src/presentation/screens/CheckoutScreen.tsx
import { SentryLogger } from '../../infrastructure/logging/SentryLogger';   // ✖ presentation → infrastructure

export function CheckoutScreen() {
  SentryLogger.error('pago rechazado');
}
```

**Opción A — interfaz en el dominio + inyección.** El contrato `Logger` vive en `domain` (o `domain/shared`); `infrastructure` lo implementa y el árbol de composición lo inyecta. Es la solución canónica: ninguna capa exterior conoce a otra capa exterior.

```ts
// src/domain/shared/Logger.ts — TypeScript puro ✔
export interface Logger {
  error(message: string): void;
}

// src/infrastructure/logging/SentryLogger.ts
import { Logger } from '../../domain/shared/Logger';   // infrastructure → domain ✔
export class SentryLogger implements Logger { /* ... */ }
```

```tsx
// src/presentation/screens/CheckoutScreen.tsx
import { Logger } from '../../domain/shared/Logger';   // presentation → domain ✔

export function CheckoutScreen({ logger }: { logger: Logger }) {
  logger.error('pago rechazado');
}
```

**Opción B — hook `useLogger` en presentation.** Un solo hook envuelve la implementación (recibida vía Context desde la raíz de la app) y todas las pantallas lo usan. El acoplamiento queda contenido en un archivo en vez de regado por 40:

```tsx
// src/presentation/hooks/useLogger.ts
import { createContext, useContext } from 'react';
import { Logger } from '../../domain/shared/Logger';   // ✔ solo el contrato

export const LoggerContext = createContext<Logger | null>(null);
export const useLogger = (): Logger => useContext(LoggerContext)!;

// App.tsx (raíz de composición) provee la impl de infrastructure UNA vez
```

```tsx
// cualquier pantalla
const logger = useLogger();   // ✔ sin saber qué logger es
```

**Opción C — la excepción documentada.** Si el proyecto es chico y montar inyección para un logger te parece sobreingeniería hoy, un `autopsia-ignore` con razón es una decisión legítima y visible en el código:

```ts
// autopsia-ignore-next-line dependency-direction -- logger global consciente, evaluar DI si crece
import { SentryLogger } from '../../infrastructure/logging/SentryLogger';
```

La trampa a evitar es la cuarta opción silenciosa: apagar la regla entera porque el logger la dispara. Usa la excepción puntual, no `"off"`.

## direct-data-access

**Qué detecta:** archivos de las capas listadas en `noDirectDataAccessIn` (típicamente `presentation`) importando módulos de red/datos (`dataAccessModules`: axios, Supabase, AsyncStorage…) o usando directamente `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `sessionStorage` o `indexedDB`.

Traer solo enumeraciones, tipos o errores no cuenta: `TaskStatus` de `@prisma/client` o `isAxiosError` no piden nada.

**Malo** — la pantalla hace la petición ella misma:

```tsx
// src/presentation/screens/HomeScreen.tsx
import axios from 'axios';

export function HomeScreen() {
  useEffect(() => {
    axios.get('/events').then((r) => setEvents(r.data));   // ✖
  }, []);
}
```

**Bueno** — la petición vive en un repositorio; la pantalla solo consume el resultado:

```ts
// src/data/repositories/EventRepository.ts
import axios from 'axios';                                  // aquí sí ✔

export class EventRepository {
  async getAll(): Promise<Event[]> {
    const { data } = await axios.get('/events');
    return data;
  }
}
```

**Por qué importa:** este es el import que más duele a los 6 meses. Para testear esa pantalla necesitas mockear axios; cuando el backend cambia el shape de la respuesta, el cambio está regado por la UI; y agregar manejo de errores o retry consistente se vuelve imposible porque cada pantalla lo hace a su manera. Centralizado en repositorios, todo eso se arregla en un solo lugar.

**Cómo ignorarla legítimamente:** una pantalla de diagnóstico interna que hace ping a un healthcheck, por ejemplo:

```ts
// autopsia-ignore-next-line direct-data-access -- pantalla de debug interna, no producción
import axios from 'axios';
```

## forbidden-external

**Qué detecta:** módulos npm prohibidos en una capa, según el `forbiddenExternal` de esa capa. El uso principal: mantener `domain` como TypeScript puro, libre de `react`, `react-native`, `axios`, `@supabase`…

**Malo** — un caso de uso que importa axios "solo para una cosita":

```ts
// src/domain/usecases/GetEventsUseCase.ts
import axios from 'axios';                                  // ✖

export class GetEventsUseCase {
  async execute() {
    await axios.get('/health');   // el dominio ahora depende de la red
    // ...
  }
}
```

**Bueno** — el dominio define el contrato; la implementación con axios vive en `data`:

```ts
// src/domain/usecases/GetEventsUseCase.ts — TypeScript puro ✔
export interface HealthCheck {
  ping(): Promise<boolean>;
}

export class GetEventsUseCase {
  constructor(private health: HealthCheck) {}
}
```

**Por qué importa:** el dominio es la parte de tu app que debería sobrevivir a cualquier cambio de framework: son las reglas del negocio. Si importa React o axios, ya no puedes correrlo en un test de Node sin montar medio entorno, ni reusarlo (en una web, en un script) sin arrastrar dependencias móviles.

**Cómo ignorarla legítimamente:** una librería puramente utilitaria que decidiste permitir en dominio mientras la envuelves:

```ts
// autopsia-ignore-next-line forbidden-external -- date-fns es puro, pendiente envolver en util propia
import { addDays } from 'date-fns';
```

(La alternativa más limpia: quitar ese módulo del `forbiddenExternal` de la capa si la decisión es permanente.)

## circular-deps

**Qué detecta:** ciclos de imports — `A → B → A`, o cadenas más largas `A → B → C → A`. Se reporta cada ciclo una sola vez.

**Malo** — dos helpers que se importan mutuamente:

```ts
// helperA.ts
import { b } from './helperB';
export const a = () => b() + 1;

// helperB.ts
import { a } from './helperA';   // ✖ ciclo A → B → A
export const b = () => a() - 1;
```

**Bueno** — lo compartido se extrae a un tercer módulo del que ambos dependen:

```ts
// shared.ts
export const base = 1;

// helperA.ts
import { base } from './shared';   // ✔ A → shared ← B

// helperB.ts
import { base } from './shared';
```

**Por qué importa:** los ciclos producen los bugs más raros de diagnosticar en JavaScript: un módulo que a veces es `undefined` según el orden de carga, especialmente con Metro/React Native. También hacen imposible extraer o testear un módulo sin arrastrar al otro.

**Cómo ignorarla legítimamente:** un ciclo conocido que no puedes romper todavía — marca **una** de sus aristas:

```ts
// autopsia-ignore-next-line circular-deps -- ciclo legacy models<->serializers, ticket ARQ-30
import { serialize } from './serializers';
```

## feature-boundaries

Garantiza el aislamiento entre módulos o features e impone el uso de APIs Públicas (`index.ts`).
Los archivos de una feature (o fuera de ellas) no pueden importar módulos internos o privados de otra feature; deben consumir el contrato expuesto en su punto de entrada (`index.ts` o `public.ts`).

```ts
// Mal: importando archivos internos y privados entre features
// src/features/checkout/screens/CheckoutScreen.tsx
import { internalTokenHelper } from '../../auth/internal/token';

// Bien: consumiendo a través de la API pública
// src/features/checkout/screens/CheckoutScreen.tsx
import { useAuth, AuthToken } from '../../auth';
```

Opcionalmente, `allowedCrossImports` permite definir qué features pueden depender entre sí:

```json
{
  "features": {
    "patterns": ["src/features/*", "features/*"],
    "enforcePublicApi": true,
    "allowedCrossImports": {
      "checkout": ["auth", "catalog"],
      "auth": []
    }
  }
}
```

Con `"isolated": true`, una feature tampoco puede usar otra de su misma carpeta, ni por su `index.ts`. Es la regla de slices de [Feature-Sliced Design](recipes/feature-sliced.es.md).

## domain-purity

Nivel por defecto: `error`. Se aplica a las capas llamadas `domain`, `core`, `entities`, `model` o `business`. La Dependency Rule dice que el código interior no debe conocer nada del exterior, tampoco sus formatos de datos. Esta regla cubre lo que los imports por sí solos no muestran:

- globales del entorno como `fetch`, `localStorage`, `window` o `document`, y JSX;
- imports solo de tipos desde una capa que no está en `allowedDependencies`.

```ts
// Malo: src/domain/usecases/getUser.ts
import type { UserRow } from '../../data/schema';
export const getUser = (id: string): Promise<UserRow> => fetch(`/users/${id}`).then((r) => r.json());

// Bueno: el dominio declara el contrato y una capa exterior lo implementa
export interface User { id: string; name: string }
export interface UserRepository { byId(id: string): Promise<User> }
export const getUser = (id: string, users: UserRepository) => users.byId(id);
```

## react-hooks

Nivel por defecto: `error`. React identifica los hooks por su orden de llamada, así que estos patrones rompen la app:

- un hook dentro de una condición, un bucle o un callback, o después de un `return` temprano;
- un `useEffect` sin arreglo de dependencias que cambia el estado: renderiza sin parar;
- un efecto que cambia siempre el mismo estado que lo activa: `useEffect(() => { setCount(count + 1); }, [count])`.

```tsx
// Malo
if (!user) return null;
const [open, setOpen] = useState(false);

// Bueno: los hooks primero
const [open, setOpen] = useState(false);
if (!user) return null;
```

También avisa de:

- Un `setInterval` o una suscripción que usa el primer valor de un estado: `setInterval(() => setTotal(total + 1))` con `[]`.
- Un estado que se lee en `useCallback` o `useMemo` y falta en sus dependencias.
- Un estado que se cambia al pintar, fuera de un evento o un efecto.

En `useEffect` no comprueba que el arreglo de dependencias esté completo. Para eso mantén `eslint-plugin-react-hooks`.

## bug-risk

Nivel por defecto: `warning`. Código que compila y suele fallar al ejecutarse:

| Patrón | Qué pasa |
|---|---|
| Promesa sin `await`, `.catch()` ni `void` | Si falla, nadie se entera |
| `lista.forEach(async …)`, y también `filter`, `some`, `every`, `find` y `sort` | Nada espera a las promesas; en `filter` siempre son verdaderas |
| `new Promise(async …)` | Los errores se pierden y la promesa no termina nunca |
| JSX en `.map()` sin `key`, con la misma para todas, o `key={index}` en una lista que cambia | Las filas intercambian su estado |
| `{items.length && <Lista />}` | Pinta un `0`; en React Native, fuera de `<Text>`, la app se cierra |
| `items.push(x); setItems(items)` | React no ve el cambio |
| `prisma.user.update(…)` o `db.insert(…).values(…)` sin `await` | Prisma y Drizzle no mandan la consulta: el cambio nunca ocurre |
| `if (estado = 'ok')` | Asigna en vez de comparar |
| `if (puedeEditar(id))` cuando la función es asíncrona y falta `await` | La condición siempre se cumple |
| `esperar(500);` sin `await` | No hay ninguna pausa |
| `lista.map((x) => { … })` con llaves y sin `return` | La lista sale vacía |
| `precios.sort()` con números | Los ordena como texto: 100 antes que 20 |
| `new NotFoundException(…)` sin `throw` | El error se crea y se tira |
| `await [cargar(), guardar()]` | No espera a ninguna: falta `Promise.all` |
| `if (!esquema.safeParse(dato))` sin `.success` | Da por bueno cualquier dato |
| `for (…; i <= lista.length; …)` | Lee una posición que no existe |
| `try { return guardar(); } catch` sin `await` | Ese `catch` no se entera del error |
| `c.json(…)`, `NextResponse.json(…)` o `Astro.redirect(…)` sin `return` | La respuesta no se envía |
| `redirect()` de Next dentro de un `try` | El `catch` lo detiene y nadie cambia de página |
| `deleteMany()`, `db.update(…).set(…)` o `DELETE FROM` sin filtro | Alcanza toda la tabla. Si es a propósito, dilo en el nombre de la función: `resetDatabase` |
| `prisma.…` dentro de `prisma.$transaction(async (tx) => …)` | Ese cambio no se deshace si algo falla |
| Un componente creado dentro de otro, o `key={Math.random()}` | Se pierde lo escrito y el foco |

Las promesas sueltas solo se marcan cuando el análisis puede seguir la función llamada. Para una cobertura total activa `@typescript-eslint/no-floating-promises`.

## security

Nivel por defecto: `error`.

| Patrón | Opción más segura |
|---|---|
| `dangerouslySetInnerHTML`, `innerHTML`, `insertAdjacentHTML` o `document.write` con valores sin sanear | Texto normal, o DOMPurify |
| `eval`, `new Function`, `setTimeout('código')` | Una función o un mapa de operaciones |
| Tokens o contraseñas en `localStorage` / `sessionStorage` | Una cookie `HttpOnly`, `Secure` y `SameSite` |
| Secretos en variables públicas (`VITE_`, `NEXT_PUBLIC_`, `EXPO_PUBLIC_`…) | Leerlos solo en el servidor |
| `postMessage(datos, '*')` | El origen exacto del destinatario |
| Tokens, contraseñas o valores de sesión creados con `Math.random()` | `crypto.randomUUID()` |
| Consultas SQL con valores dentro del texto | Parámetros (`?`, `$1`) o la plantilla `` sql`…` `` |
| `exec()` con valores dentro del comando | `execFile` o `spawn` con una lista |
| `cors()` con cualquier origen y `credentials: true` | La lista exacta de orígenes |
| `process.env.JWT_SECRET ?? 'dev'`, o la clave escrita en `sign()` o `jwt()` | Detener el arranque si falta la variable |
| `decode()` de un JWT sin `verify()` en el archivo (solo en el servidor) | `verify()` con tu clave |
| Una contraseña dentro de lo que responde una ruta | Responder solo los campos necesarios |
| Una contraseña guardada tal cual, con `md5` o con menos de 10 vueltas de bcrypt | bcrypt con 10 vueltas o más, o argon2 |
| Contraseñas o tokens en `console.log` o en el registro | Quitarlos del mensaje |
| `ignoreExpiration: true`, o `jwt.sign()` sin `expiresIn` | Sesiones que caducan |
| Una cookie de sesión sin `httpOnly` | `httpOnly: true` |
| La sesión en MMKV sin `encryptionKey`, o en un envoltorio propio de AsyncStorage | Keychain o SecureStore |
| `rejectUnauthorized: false` | Indicar el certificado con `ca` |
| `error.stack` en la respuesta | Escribirlo en el registro |
| Redirecciones, `fetch` o archivos elegidos por la petición | Una lista de valores permitidos |

Busca patrones; no es una auditoría de seguridad: no sigue los datos entre archivos ni revisa tus dependencias. Para eso usa también `npm audit`.

## clean-code

Nivel por defecto: `warning`. Los límites se cambian en [`limits`](configuration.es.md#plataforma-y-límites).

| Comprobación | Límite por defecto |
|---|---|
| Líneas de código por función que no es componente ni hook | 60 |
| Líneas de código por archivo | 500 |
| Complejidad cognitiva por función | 15 |
| Bloques anidados | 4 |
| Parámetros | 4 |
| `any` explícito, `@ts-ignore`, `@ts-nocheck` | no permitidos |
| Copias exactas de una función | no permitidas |

Las líneas vacías y los comentarios no cuentan. La complejidad cognitiva mide cuánto cuesta seguir el flujo: anidar pesa más que una serie plana de condiciones. Antes de subir el límite, prueba con returns tempranos y funciones con nombre. Los nombres y la calidad del diseño siguen necesitando revisión humana.

## unused-export

Nivel por defecto: `warning`. Una función, clase o constante exportada que ningún otro archivo importa. Hace creer que algo depende de ella y nadie se atreve a cambiarla.

```ts
// src/domain/price.ts
export const formatPrice = (n: number) => `$${n}`;  // se usa en una pantalla ✔
export const roundPrice = (n: number) => Math.round(n);  // ✖ nadie la importa
```

Quita `export` si solo se usa dentro del archivo, o bórrala. Para evitar falsas alarmas no mira:

- archivos que nadie importa, porque pueden ser una ruta o el punto de entrada;
- los `index.ts`, los tipos y los `export default`;
- nombres que aparecen en tus tests o en archivos que la configuración ignora.

## contracts

Nivel por defecto: `error`. Comprueba lo que tu proyecto promete sobre sus rutas de Hono y Express. No hace nada hasta que declaras [`contracts`](configuration.es.md#contracts); el preset `backend` incluye el primero.

```ts
app.post('/users', async (c) => {
  const user = await c.req.json();        // ✖ usa body sin validar
  return c.json(await saveUser(user));
});

app.post('/users', zValidator('json', userSchema), async (c) => {
  return c.json(await saveUser(c.req.valid('json')));  // ✔
});
```

Cuenta como validado lo que pasa por un middleware validador, por `request` de una ruta OpenAPI, por `schema.parse()` y similares, o por una función del proyecto que lo valida dentro. Un `if (!user.name)` no es suficiente.

Sigue los routers entre archivos (`app.route('/users', users)`), los prefijos y el orden: en Hono, un `use()` escrito después de la ruta no la protege. No sigue routers creados de forma dinámica ni los de otros frameworks.

## test-quality

Nivel por defecto: `warning`; el preset `backend` lo pone en `error`. Tests que salen en verde sin demostrar que el código funciona:

| Patrón | Qué pasa |
|---|---|
| Un test sin ninguna comprobación | Pasa aunque el resultado sea incorrecto |
| `expect(true).toBe(true)`, `expect(x).toBe(x)` | Siempre se cumple |
| Solo `toBeDefined()`, `toBeTruthy()` o `not.toBeNull()` | Un valor equivocado también pasa |
| `vi.mock('./users')` en `users.test.ts` | Prueba el mock y no tu código |
| Comprobar lo que devuelve un `vi.fn()` propio | Ese valor lo puso el test |
| Un `expect` dentro de `try` con un `catch` que no hace nada | El fallo se pierde |
| Todos los `expect` dentro de un `if` o un `catch` | Puede terminar sin comprobar nada |
| `.skip` y `.only` | Hay tests que no se ejecutan |

Lee los archivos `*.test.*` y `*.spec.*`, que no cuentan como arquitectura ni cambian la cobertura. Acepta `assert`, Testing Library, Supertest y tus propios helpers. Si `verify` encuentra tests así, no da los tests por buenos aunque pasen.

No sabe si el valor esperado es el correcto: eso solo lo sabes tú.

## broken-flow

Nivel por defecto: `error`. Compila y se ve bien, pero al usarlo no funciona. Es lo que más se le escapa a una IA, porque cada archivo por separado parece correcto.

| Patrón | Qué pasa |
|---|---|
| `navigation.navigate('OrderDetail')`, también a través de una función tuya, sin registrar `OrderDetail` | Al tocar no ocurre nada |
| `<View>Hola</View>` | React Native no muestra el texto, y en versiones antiguas cierra la app |
| Importar un paquete que no está en `package.json` ni instalado | La app no compila; si es un script suelto, solo él deja de funcionar |
| `<Boton label="Pagar" />` sin el `onPress` que tu componente exige | Falla al tocarlo |
| `react-native-vision-camera` sin `CAMERA` en `AndroidManifest.xml` o sin su clave en `Info.plist` | Android niega el acceso; iOS cierra la app |
| `process.env.API_URL` en React Native, o sin `EXPO_PUBLIC_` en Expo | En el teléfono vale `undefined` |
| `app.get('/:id')` escrita antes que `app.get('/me')` | `/me` nunca se ejecuta |
| `c.json(findUser(id))` sin `await` | Quien llama recibe `{}` |
| Un controlador de NestJS que ningún módulo registra | Sus rutas responden 404 |
| Un campo de un DTO sin ninguna regla | Nest lo descarta, lo rechaza o deja pasar cualquier valor |
| Un DTO dentro de otro sin `@ValidateNested()` | Sus campos no se validan |
| Código o variables del servidor en un componente de cliente de Next.js | La página falla o el valor es `undefined` |
| `export default async function` en un componente con `'use client'` | React no puede mostrarlo |
| Un componente con `onClick` en Astro sin `client:*` | Se ve, pero no responde |
| `<button onClick={…}>` en un archivo `.astro` | Astro no lo envía al navegador |
| Una clase de NestJS que pide un servicio que su módulo no tiene | La API no arranca |
| `<form onSubmit={guardar}>` sin `preventDefault()` | La página se recarga y se pierde lo escrito |
| `<Image source={{ uri }} />` sin tamaño en React Native | La imagen no se ve |

Las pantallas se siguen entre archivos, también con la API estática de React Navigation. Si algún nombre solo se conoce al ejecutar, la regla calla en lugar de adivinar. Con Expo Router no revisa direcciones.

Los permisos se comprueban en las librerías de cámara, ubicación, contactos, voz, Bluetooth, biometría, NFC, calendario y fotos más usadas. No revisa el resto.

## api-calls

Nivel por defecto: `error`. La app llama a una ruta que el backend no publica, o con otro método:

```ts
fetch(`${API}/api/order`);                          // ✖ el backend tiene /api/orders
fetch(`${API}/api/orders`, { method: 'DELETE' });   // ✖ solo acepta GET y POST
```

Lee `fetch`, axios, ky y ofetch, y las rutas de Hono, Express, Next y Expo Router. En un monorepo funciona solo; si la API está en otro proyecto, indícala con [`backend`](configuration.es.md#backend).

Compara desde el final de la dirección, así que acepta prefijos en la URL base o en un proxy. Si una llamada no se parece en nada a tu backend, supone que va a otro servicio y no avisa.

## unfinished

Nivel por defecto: `warning`. Controles que se ven terminados y no hacen nada:

```tsx
<Pressable onPress={() => {}}><Text>Pagar</Text></Pressable>          // ✖ función vacía
<Button title="Enviar" onPress={() => console.log('enviar')} />       // ✖ solo escribe en la consola
<button>Guardar</button>                                              // ✖ sin acción
```

También `onPress={() => navigation.goBack}`, que nombra la función sin llamarla, un componente que recibe `onPress` y no lo usa, y un campo con `value` donde nada guarda lo que se escribe.

Acepta los desactivados, los que reciben sus props de fuera, los que están en un formulario y los que explican con un comentario por qué están vacíos.

Un botón que le avisa a la persona («Próximamente») se queda como aviso y no te impide publicar: puede ser a propósito.

## release-ready

Nivel por defecto: `warning`. Vale mientras desarrollas, pero no para publicar:

- Una dirección como `http://localhost:3000` o `10.0.2.2` en el código de la app, sin comprobar `__DEV__`.
- La versión `release` de Android firmada con `signingConfigs.debug`.
- Una versión `release` de Android con `debuggable true`.
- Rutas y acciones de servidor que cambian datos sin comprobar quién llama. Si ninguna ruta pide sesión, se avisa una sola vez.
- Una app de iOS sin `PrivacyInfo.xcprivacy`.

Al publicar, aceptar un hallazgo no basta: los confirmados de esta regla, de `unfinished` y de `security` siguen contando en [`autopsia ready`](publish.es.md).

<a id="memory-leak"></a><a id="render-bottleneck"></a><a id="runtime-safety"></a><a id="scrollview-map"></a><a id="flatlist-performance"></a><a id="component-size"></a>

## Reglas de React Native y calidad

Todas son `warning` por defecto. Las propias de React Native no se ejecutan en paquetes web.

| Regla | Detecta |
|---|---|
| `memory-leak` | Temporizadores, suscripciones o `Animated.loop()` en un `useEffect` que no se limpian al desmontar |
| `render-bottleneck` | `value={{…}}` en un Provider sin `useMemo`, `.filter().map()` dentro del JSX, animaciones sin `useNativeDriver`, `console.log` en producción, páginas de Astro que cargan todas sus islas con `client:load` y [estado derivado](#estado-derivado) |
| `runtime-safety` | `JSON.parse()` sin `try/catch`, `catch {}` y `.catch(() => {})` vacíos, `fetch` sin comprobar `res.ok`, respuestas viejas que pisan a las nuevas, cargas que no terminan, `.sort()` sobre el estado, tokens en `AsyncStorage` y claves escritas en el código: las de formato conocido, las que su nombre delata y las direcciones de base de datos con contraseña |
| `scrollview-map` | Listas dinámicas con `.map()` dentro de un `ScrollView` |
| `flatlist-performance` | `FlatList` sin `keyExtractor`, con `renderItem` creado en línea o dentro de un `ScrollView` |
| `component-size` | Componentes o hooks que pasan del límite de líneas |

<a id="estado-derivado"></a>
### Estado derivado

Un efecto que solo copia al estado algo que ya se puede calcular muestra primero el valor viejo y renderiza dos veces:

```tsx
// Malo
const [total, setTotal] = useState(0);
useEffect(() => { setTotal(items.length); }, [items]);

// Bueno
const total = items.length;
```

Solo se avisa cuando el valor sale entero de las dependencias y nada más cambia ese estado.

<a id="ignore-comments"></a>
## Comentarios de escape (referencia)

```ts
// autopsia-ignore-next-line <regla> [-- razón]   → suprime esa regla en la línea siguiente
// autopsia-ignore-file <regla> [-- razón]        → suprime esa regla en todo el archivo (ponlo al inicio)
```

- El nombre de regla es el de los títulos de esta página, por ejemplo `dependency-direction` o `clean-code`.
- **Sin nombre de regla se suprimen TODAS las reglas** en esa línea/archivo. Funciona, pero es mala práctica: nombra la regla y deja la razón tras `--` para que la excepción quede documentada y revisable.
- Las violaciones suprimidas no se listan en el reporte; solo se muestra el conteo: `N suprimida(s) con comentarios autopsia-ignore`.

¿Cuándo usar cada mecanismo?

| Situación | Herramienta |
|---|---|
| Deuda heredada masiva al adoptar la herramienta | [Baseline](getting-started.es.md#adopting-autopsia-in-a-legacy-project) |
| Excepción puntual y justificada en una línea | `autopsia-ignore-next-line` con regla y razón |
| Una regla no aplica (aún) a tu proyecto | `"rules": { "<regla>": "warning" }` u `"off"` en el [config](configuration.es.md) |

## Imports de tipos

Se excluyen imports explícitos de tipos y bindings ordinarios resueltos exclusivamente a interfaces o aliases de tipos. Se siguen alias y reexportaciones con nombres. Si una declaración mezcla tipos y valores, conserva su arista completa. Clases, enums, namespaces, `export *`, imports de efectos secundarios y símbolos inciertos conservan dependencias.

La evidencia permanece en JSON como `typeOnly`; las reglas y el grafo de ejecución la excluyen. No se reescribe tu código ni se reproduce todo el comportamiento de Metro.
