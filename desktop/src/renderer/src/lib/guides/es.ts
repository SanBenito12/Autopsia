import type { Guide } from './types';

/** Guías en español. */
export const es: Record<string, Guide> = {
  'dependency-direction': {
    why: 'Si una capa conoce a otra que no le corresponde, cada cambio en esa capa (otra API, otra base de datos, caché) obliga a tocar archivos que no deberían enterarse. También impide probar esta capa con dobles falsos.',
    fixes: [
      'Define el contrato (una interfaz) en una capa permitida, normalmente domain, e importa solo ese contrato.',
      'Haz que la capa importada implemente el contrato y conéctalos en la raíz de composición (App.tsx, src/app o src/di).',
      'Si el import es una decisión consciente, añade una excepción puntual con el motivo; no apagues la regla entera.',
    ],
    ignoreReason: 'motivo y ticket',
    badCode: `// ❌ En presentation/screens/LoginScreen.tsx
import { authService } from '../../data/sources/authService';`,
    goodCode: `// ✅ En presentation/screens/LoginScreen.tsx
import type { AuthRepository } from '../../domain/repositories/AuthRepository';
// Recibe el caso de uso o repositorio inyectado desde domain/di`,
  },
  'direct-data-access': {
    why: 'Cuando la UI llama a la red o al almacenamiento directamente, para probarla hay que simular esa librería, y los errores, reintentos y cambios de formato quedan repartidos por las pantallas.',
    fixes: [
      'Mueve la llamada a un repositorio o servicio fuera de esta capa.',
      'Expón un caso de uso o un hook que la pantalla consuma sin saber qué librería hay detrás.',
      'Para una pantalla interna de depuración, una excepción puntual con motivo es válida.',
    ],
    ignoreReason: 'pantalla interna, no producción',
    badCode: `// ❌ En presentation: llamada directa a red o storage
const res = await fetch('https://api.miapp.com/login');`,
    goodCode: `// ✅ En presentation: delega al caso de uso del dominio
const session = await loginUseCase.execute(email, password);`,
  },
  'forbidden-external': {
    why: 'Esta capa debería poder ejecutarse y probarse sin el framework ni la red. Un paquete prohibido la ata a un entorno concreto y arrastra dependencias al reutilizarla.',
    fixes: [
      'Define en esta capa una interfaz con lo que necesitas y deja la implementación con el paquete en una capa exterior.',
      'Si el paquete es puramente utilitario y la decisión es permanente, quítalo de forbiddenExternal en la configuración.',
    ],
    ignoreReason: 'paquete puro, pendiente envolver',
  },
  'circular-deps': {
    why: 'Los ciclos provocan módulos que a veces llegan como undefined según el orden de carga, sobre todo con Metro, y hacen imposible probar o mover un archivo sin arrastrar al otro.',
    fixes: [
      'Extrae lo que ambos comparten a un tercer módulo del que dependan los dos.',
      'Si uno solo necesita tipos, usa import type. La relación sigue en el grafo de tipos y deja de formar parte del ciclo de ejecución.',
      'Si el ciclo es heredado y aún no puedes romperlo, marca una sola de sus aristas con una excepción.',
    ],
    ignoreReason: 'ciclo heredado, ticket',
  },
  'feature-boundaries': {
    why: 'Importar archivos internos de otra feature acopla ambas a detalles que pueden cambiar sin aviso. La API pública (index.ts) es el contrato estable entre features.',
    fixes: [
      'Importa desde el index.ts de la feature y exporta allí lo que realmente deba ser público.',
      'Si dos features deben depender una de otra, decláralo en features.allowedCrossImports.',
    ],
    ignoreReason: 'migración a API pública',
  },
  'scrollview-map': {
    why: 'Un <ScrollView> con .map() monta y mantiene en memoria todos los elementos de la lista al mismo tiempo. Cuando la lista crece (historial, catálogo, feed), bloquea el hilo JS/UI en React Native y dispara el consumo de RAM.',
    fixes: [
      'Reemplaza <ScrollView>{items.map(...)}</ScrollView> por <FlatList data={items} keyExtractor={(item) => item.id} renderItem={renderItem} /> (o FlashList).',
      'Si necesitas cabecera o formulario encima de la lista, pásalos en ListHeaderComponent y ListFooterComponent del FlatList en vez de envolverlo en un ScrollView.',
      'Si la lista tiene un número fijo y pequeño de elementos que proviene de una variable local, conviértela en constante en MAYÚSCULAS o añade una excepción puntual.',
    ],
    ignoreReason: 'lista corta de tamaño acotado',
    badCode: `<ScrollView>
  {items.map((item) => <ItemRow key={item.id} item={item} />)}
</ScrollView>`,
    goodCode: `<FlatList
  data={items}
  keyExtractor={(item) => String(item.id)}
  renderItem={renderItem}
/>`,
  },
  'flatlist-performance': {
    why: 'Sin keyExtractor, React Native usa el índice y re-renderiza filas de más al insertar o borrar. Y si pasas una función inline en renderItem={({ item }) => ...}, se crea una referencia nueva en cada render de la pantalla, forzando trabajo extra al hacer scroll.',
    fixes: [
      'Añade un keyExtractor estable basado en el identificador único del ítem: keyExtractor={(item) => String(item.id)}.',
      'Extrae la función renderItem fuera del componente o envuélvela en useCallback, y envuelve el componente de la fila con React.memo.',
    ],
    ignoreReason: 'lista estática pequeña',
    badCode: `<FlatList
  data={items}
  renderItem={({ item }) => <Row item={item} />}
/>`,
    goodCode: `const renderItem = useCallback(({ item }: { item: Item }) => <Row item={item} />, []);
<FlatList data={items} keyExtractor={(item) => item.id} renderItem={renderItem} />`,
  },
  'component-size': {
    why: 'Cuando una pantalla (por ejemplo LoginScreen o HomeScreen) o un hook supera el límite de líneas, suele mezclar diseño visual, validación de formularios, navegación y llamadas a datos en un solo archivo difícil de probar y mantener.',
    fixes: [
      'Extrae la lógica de estado, efectos y validaciones a un hook dedicado (ej. useLoginForm) o caso de uso en domain/application.',
      'Divide la interfaz en subcomponentes cohesivos (cabecera, formulario, estados vacíos o modales) en archivos separados.',
    ],
    ignoreReason: 'componente de presentación extenso pendiente de dividir',
  },
  'memory-leak': {
    why: 'Comprueba si el recurso sigue activo al cerrar la pantalla. Una tarea que permanece activa puede retener referencias y consumir batería.',
    fixes: [
      'Guarda la referencia del timer (useRef o variable local en useEffect) y llama siempre a clearTimeout / clearInterval dentro de return () => ... al desmontar.',
      'En suscripciones (subscribe, addEventListener), devuelve la función de desuscripción: return () => sub.remove() o return () => unsubscribe().',
      'En Animated.loop(...), asigna la animación a una constante (const loop = Animated.loop(...)) y deténla en el cleanup: return () => loop.stop().',
    ],
    ignoreReason: 'timer global controlado manualmente',
    badCode: `useEffect(() => {
  Animated.loop(Animated.timing(pulse, { toValue: 1, useNativeDriver: true })).start();
  const id = setTimeout(() => focusInput(), 200);
}, []);`,
    goodCode: `useEffect(() => {
  const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, useNativeDriver: true }));
  loop.start();
  const id = setTimeout(() => focusInput(), 200);
  return () => { loop.stop(); clearTimeout(id); };
}, []);`,
  },
  'render-bottleneck': {
    why: 'Un valor de contexto inestable o un cálculo costoso puede aumentar el trabajo por render. Mide el impacto en el dispositivo antes de optimizar.',
    fixes: [
      'Envuelve el objeto value del Context.Provider en useMemo(() => ({ ... }), [deps]). Si tienes un cronómetro (setInterval cada 1s), sepáralo en un contexto independiente para no re-renderizar toda la app en cada tick.',
      'Mueve las cadenas .filter().map() o .sort() del JSX a un useMemo.',
      'Elimina console.log / console.debug de producción o envuélvelos en un logger que solo imprima cuando __DEV__ sea true.',
    ],
    ignoreReason: 'optimización no crítica en esta vista',
    badCode: `// ❌ Re-renderiza a todos los consumidores en cada cambio o tick de reloj
return (
  <RentalContext.Provider value={{ activeRental, remainingSeconds, startRental }}>
    {children}
  </RentalContext.Provider>
);`,
    goodCode: `// ✅ Memoiza el value y separa estados de alta frecuencia (reloj 1s)
const value = useMemo(
  () => ({ activeRental, startRental }),
  [activeRental, startRental]
);
return <RentalContext.Provider value={value}>{children}</RentalContext.Provider>;`,
  },
  'runtime-safety': {
    why: 'Estos patrones causan los bugs más graves en producción: crashes inmediatos al abrir la app (JSON.parse sin try/catch), pantallas congeladas en "Cargando..." para siempre (setLoading(true) sin finally), corrupción de estado (.sort() in-place) y robo de sesión (tokens en AsyncStorage plano).',
    fixes: [
      'Envuelve siempre JSON.parse en un bloque try / catch y devuelve un valor seguro por defecto (null) si el dato está corrupto.',
      'Cuando actives un estado de carga (setIsLoading(true)), apágalo siempre dentro de un bloque finally { setIsLoading(false); } para que nunca quede trabado.',
      'No mutes arreglos con lista.sort() o lista.reverse(); clona primero con [...lista].sort(...).',
      'Guarda tokens de acceso/refresco en expo-secure-store o react-native-keychain en lugar de AsyncStorage.',
    ],
    ignoreReason: 'validado previamente o entorno controlado',
    badCode: `// ❌ Si falla la red, isQrLoading queda en true para siempre; JSON.parse puede crashear
const data = JSON.parse(rawStorage);
try {
  setIsQrLoading(true);
  await fetchQrImage();
  setIsQrLoading(false);
} catch {}`,
    goodCode: `// ✅ Seguro contra datos corruptos y siempre libera el estado de carga
let data = null;
try { data = JSON.parse(rawStorage); } catch (e) { logger.warn(e); }
try {
  setIsQrLoading(true);
  await fetchQrImage();
} catch (err) {
  setError(err);
} finally {
  setIsQrLoading(false);
}`,
  },
  'domain-purity': {
    why: 'El dominio son las reglas del negocio: si usa fetch, localStorage, window o tipos de la capa de datos, no puede probarse ni reutilizarse sin ese entorno, y un cambio de API lo obliga a cambiar.',
    fixes: [
      'Define en domain una interfaz con lo que necesitas y los tipos propios del negocio.',
      'Implementa esa interfaz en data o infrastructure y traduce ahí los formatos externos.',
    ],
    ignoreReason: 'migración en curso, ticket',
    badCode: `// domain/getUser.ts
const user = await fetch('/api/user');`,
    goodCode: `// domain/UserRepository.ts
export interface UserRepository { get(): Promise<User>; }`,
  },
  'react-hooks': {
    why: 'React identifica cada hook por el orden en que se llama. Si un render se salta alguno, mezcla los estados o lanza un error y la pantalla se cae.',
    fixes: [
      'Mueve todos los hooks al inicio del componente, antes de cualquier return.',
      'Pon la condición dentro del hook, no alrededor.',
      'Añade siempre el arreglo de dependencias a los efectos que cambian estado.',
    ],
    ignoreReason: 'la condición es constante durante toda la vida del componente',
    badCode: `if (!open) return null;
const [name, setName] = useState('');`,
    goodCode: `const [name, setName] = useState('');
if (!open) return null;`,
  },
  'bug-risk': {
    why: 'Este código compila, pero falla con datos reales: errores que nadie ve, filas con el estado cambiado o un 0 suelto en pantalla.',
    fixes: [
      'Maneja el error de cada promesa con try/catch o .catch(); usa void solo si ignorarlo es intencional.',
      'Usa el id del dato como key, nunca la posición si la lista cambia.',
      'Crea copias del estado en vez de modificarlo.',
    ],
    ignoreReason: 'comprobado: el caso no puede ocurrir',
    badCode: `{items.length && <List />}
saveUser(user);`,
    goodCode: `{items.length > 0 && <List />}
try { await saveUser(user); } catch (e) { showError(e); }`,
  },
  'security': {
    why: 'Un atacante puede aprovechar este patrón para ejecutar scripts en la sesión de tus usuarios o para obtener credenciales.',
    fixes: [
      'Muestra texto normal o sanea el HTML con DOMPurify.',
      'Guarda la sesión en una cookie HttpOnly puesta por el servidor.',
      'Mantén los secretos en el servidor, sin prefijos públicos.',
    ],
    ignoreReason: 'contenido propio, sin datos del usuario',
    badCode: `<div dangerouslySetInnerHTML={{ __html: comment }} />`,
    goodCode: `<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(comment) }} />`,
  },
  'clean-code': {
    why: 'El código difícil de leer es donde se esconden los bugs: cuantas más ramas, parámetros y copias hay, más fácil es romper algo sin notarlo.',
    fixes: [
      'Extrae cada paso a una función con nombre propio.',
      'Usa returns tempranos en vez de anidar.',
      'Agrupa los parámetros en un objeto y sustituye any por el tipo real.',
    ],
    ignoreReason: 'pendiente de dividir, ticket',
    badCode: `function price(a: any, b, c, d, e) { if (a) { if (b) { /* … */ } } }`,
    goodCode: `function price({ item, discount }: PriceInput): number {
  if (!item) return 0;
  return applyDiscount(item.cost, discount);
}`,
  },
  'unused-export': {
    why: 'Un export que nadie importa hace creer que otra parte depende de él: nadie se atreve a cambiarlo ni a borrarlo.',
    fixes: [
      'Quita la palabra export si solo se usa dentro del archivo.',
      'Bórralo si ya no se usa en ningún lado.',
    ],
    ignoreReason: 'lo usa otro paquete del repositorio',
    badCode: `export const formatPrice = (n: number) => \`$\${n}\`; // nadie la importa`,
    goodCode: `const formatPrice = (n: number) => \`$\${n}\`;`,
  },
  'contracts': {
    why: 'La ruta no cumple algo que este proyecto prometió para todas. Es justo lo que se olvida al añadir una ruta nueva o al pedírsela a una IA.',
    fixes: [
      'Valida los datos en la propia ruta con zValidator, o con schema.parse() antes de usarlos.',
      'Registra el middleware con use() antes que la ruta: en Hono el orden importa.',
      'Si la ruta debe ser pública, añádela a except en el contrato.',
    ],
    ignoreReason: 'webhook con firma comprobada',
    badCode: `app.post('/users', async (c) => {
  const user = await c.req.json();
  return c.json(await saveUser(user));
});`,
    goodCode: `app.post('/users', zValidator('json', userSchema), async (c) => {
  const user = c.req.valid('json');
  return c.json(await saveUser(user));
});`,
  },
  'test-quality': {
    why: 'Este test sale en verde aunque el código esté roto, así que da una seguridad que no existe.',
    fixes: [
      'Compara el resultado real con el valor exacto que esperas.',
      'Simula solo las dependencias, nunca el código que quieres probar.',
      'Rompe el código a propósito: si el test sigue en verde, no sirve.',
    ],
    ignoreReason: 'solo comprueba que no lanza un error',
    badCode: `it('crea el usuario', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toBeDefined();
});`,
    goodCode: `it('crea el usuario', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toEqual({ id: 1, name: 'Ana' });
});`,
  },
  'broken-flow': {
    why: 'Compila y se ve bien, pero en el teléfono no funciona: la pantalla no existe, falta un permiso o la ruta nunca se ejecuta. Es lo que más deja pasar una IA.',
    fixes: [
      'Registra la pantalla en el navegador antes de navegar a ella.',
      'Instala el paquete o declara el permiso que pide la librería.',
      'Pon las rutas concretas antes que las que llevan parámetros.',
    ],
    ignoreReason: 'la pantalla la registra otro módulo al arrancar',
    badCode: `navigation.navigate('OrderDetail'); // nadie registra OrderDetail`,
    goodCode: `<Stack.Screen name="OrderDetail" component={OrderDetailScreen} />
// …
navigation.navigate('OrderDetail');`,
  },
  'api-calls': {
    why: 'La app pide una ruta que el backend no tiene, así que siempre recibe un error y la pantalla se queda vacía.',
    fixes: [
      'Corrige la dirección o el método en la app.',
      'Crea la ruta en el backend si todavía no existe.',
    ],
    ignoreReason: 'la ruta la publica otro servicio',
    badCode: `fetch(\`\${API}/api/order\`);      // el backend tiene /api/orders`,
    goodCode: `fetch(\`\${API}/api/orders\`);`,
  },
  'unfinished': {
    why: 'El control se ve terminado, pero al tocarlo no pasa nada. Quien usa la app cree que está rota.',
    fixes: [
      'Conecta el botón con su acción real.',
      'Quítalo o desactívalo hasta que la función exista.',
    ],
    ignoreReason: 'solo evita que el toque llegue al fondo',
    badCode: `<Pressable onPress={() => {}}><Text>Pagar</Text></Pressable>`,
    goodCode: `<Pressable onPress={() => pay(order)}><Text>Pagar</Text></Pressable>`,
  },
  'release-ready': {
    why: 'Sirve mientras desarrollas, pero no para publicar: una dirección de tu equipo, la clave de desarrollo o una ruta abierta a cualquiera.',
    fixes: [
      'Usa la dirección pública fuera de __DEV__.',
      'Firma la versión release con tu propia clave.',
      'Pide sesión en las rutas que cambian datos.',
    ],
    ignoreReason: 'ruta pública a propósito',
    badCode: `const API = 'http://localhost:3000';`,
    goodCode: `const API = __DEV__ ? 'http://localhost:3000' : 'https://api.miapp.com';`,
  },
};
