import type { Guide } from './types';

/** Guides in English. */
export const en: Record<string, Guide> = {
  'dependency-direction': {
    why: 'When a layer knows about one it should not, every change there (a new API, database or cache) forces edits in files that should not care. It also stops you testing this layer with fakes.',
    fixes: [
      'Define the contract (an interface) in an allowed layer, usually domain, and import only that contract.',
      'Have the imported layer implement the contract and wire them together at the composition root (App.tsx, src/app or src/di).',
      'If the import is a deliberate decision, add a one-off exception with the reason; do not turn the whole rule off.',
    ],
    ignoreReason: 'reason and ticket',
    badCode: `// ❌ In presentation/screens/LoginScreen.tsx
import { authService } from '../../data/sources/authService';`,
    goodCode: `// ✅ In presentation/screens/LoginScreen.tsx
import type { AuthRepository } from '../../domain/repositories/AuthRepository';`,
  },
  'direct-data-access': {
    why: 'When UI calls the network or storage directly, testing it means mocking that library, and errors, retries and response changes end up spread across screens.',
    fixes: [
      'Move the call into a repository or service outside this layer.',
      'Expose a use case or hook the screen consumes without knowing which library is behind it.',
      'For an internal debug screen, a one-off exception with a reason is fine.',
    ],
    ignoreReason: 'internal screen, not production',
    badCode: `const res = await fetch('https://api.myapp.com/login');`,
    goodCode: `const session = await loginUseCase.execute(email, password);`,
  },
  'forbidden-external': {
    why: 'This layer should run and be tested without the framework or the network. A forbidden package ties it to one environment and drags dependencies along when reused.',
    fixes: [
      'Define an interface for what you need in this layer and keep the package-based implementation in an outer layer.',
      'If the package is a pure utility and the decision is permanent, remove it from forbiddenExternal in the configuration.',
    ],
    ignoreReason: 'pure package, wrap later',
  },
  'circular-deps': {
    why: 'Cycles cause modules that are sometimes undefined depending on load order, especially with Metro, and make it impossible to test or move one file without the other.',
    fixes: [
      'Extract what both share into a third module they both depend on.',
      'If one side only needs types, use import type. The type dependency remains visible and drops out of the runtime cycle.',
      'If the cycle is legacy and cannot be broken yet, mark a single edge with an exception.',
    ],
    ignoreReason: 'legacy cycle, ticket',
  },
  'feature-boundaries': {
    why: 'Importing another feature’s internal files couples both to details that can change without notice. The public API (index.ts) is the stable contract between features.',
    fixes: [
      'Import from the feature’s index.ts and export there what should really be public.',
      'If two features must depend on each other, declare it in features.allowedCrossImports.',
    ],
    ignoreReason: 'moving to public API',
  },
  'scrollview-map': {
    why: 'A <ScrollView> with .map() mounts and keeps every list item in memory at the same time. As the list grows (feed, catalog, history), it drops frames on the React Native JS/UI threads and spikes memory usage.',
    fixes: [
      'Replace <ScrollView>{items.map(...)}</ScrollView> with <FlatList data={items} keyExtractor={(item) => item.id} renderItem={renderItem} /> (or FlashList).',
      'If you have content above or below the list, pass it via ListHeaderComponent and ListFooterComponent instead of nesting inside a ScrollView.',
      'If the array is strictly bounded to a handful of items, declare it as an UPPERCASE constant or add a one-off exception.',
    ],
    ignoreReason: 'bounded short list',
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
    why: 'Without keyExtractor, React Native falls back to the array index and re-renders extra rows on insert/remove. Passing an inline arrow function to renderItem creates a new function reference on every screen render.',
    fixes: [
      'Provide a stable keyExtractor based on the item ID: keyExtractor={(item) => String(item.id)}.',
      'Hoist renderItem outside the component or wrap it in useCallback, and wrap the row component in React.memo.',
    ],
    ignoreReason: 'small static list',
    badCode: `<FlatList data={items} renderItem={({ item }) => <Row item={item} />} />`,
    goodCode: `const renderItem = useCallback(({ item }: { item: Item }) => <Row item={item} />, []);
<FlatList data={items} keyExtractor={(item) => item.id} renderItem={renderItem} />`,
  },
  'component-size': {
    why: 'When a screen (such as LoginScreen or HomeScreen) or hook grows past the line limit, it usually mixes layout, form validation, navigation and data fetching in a single file that is hard to test and maintain.',
    fixes: [
      'Extract state, effects and form validation into a dedicated hook (e.g. useLoginForm) or use case in domain/application.',
      'Split the JSX into smaller subcomponents (header, form fields, empty state, modals) in separate files.',
    ],
    ignoreReason: 'large screen pending split',
  },
  'memory-leak': {
    why: 'Check whether the resource remains active after leaving the screen. An active task may retain references and consume battery.',
    fixes: [
      'Store the timer ID (in a ref or local variable) and call clearTimeout / clearInterval inside useEffect’s return () => ... cleanup.',
      'For subscriptions (subscribe, addEventListener), return the cleanup: return () => sub.remove() or return () => unsubscribe().',
      'For Animated.loop(...), keep the animation reference (const loop = Animated.loop(...)) and stop it on unmount: return () => loop.stop().',
    ],
    ignoreReason: 'manually managed timer',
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
    why: 'An unstable context value or expensive computation can increase work per render. Profile the device before optimizing.',
    fixes: [
      'Wrap the Context.Provider value in useMemo(() => ({ ... }), [deps]). If a 1-second timer updates countdown state, isolate it into its own context so the whole app does not re-render every second.',
      'Move .filter().map() or .sort() transformations into useMemo.',
      'Remove console.log / console.debug from production code or guard them behind __DEV__.',
    ],
    ignoreReason: 'non-critical render path',
    badCode: `return (
  <RentalContext.Provider value={{ activeRental, remainingSeconds, startRental }}>
    {children}
  </RentalContext.Provider>
);`,
    goodCode: `const value = useMemo(
  () => ({ activeRental, startRental }),
  [activeRental, startRental]
);
return <RentalContext.Provider value={value}>{children}</RentalContext.Provider>;`,
  },
  'runtime-safety': {
    why: 'These patterns cause critical production bugs: startup crashes (unprotected JSON.parse), screens stuck on an infinite loading spinner (setLoading(true) without finally), silent state corruption (in-place .sort()) and plaintext token exposure in AsyncStorage.',
    fixes: [
      'Wrap JSON.parse in try / catch and return a safe fallback (null) when storage data is malformed.',
      'Whenever you set a loading state (setIsLoading(true)), reset it inside a finally { setIsLoading(false); } block.',
      'Never mutate state or props with list.sort() or list.reverse(); clone first with [...list].sort(...).',
      'Store access/refresh tokens in expo-secure-store or react-native-keychain instead of plaintext AsyncStorage.',
    ],
    ignoreReason: 'validated upstream or non-sensitive',
    badCode: `const data = JSON.parse(rawStorage);
try {
  setIsQrLoading(true);
  await fetchQrImage();
  setIsQrLoading(false);
} catch {}`,
    goodCode: `let data = null;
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
    why: 'The domain holds the business rules: if it uses fetch, localStorage, window or data-layer types, it cannot be tested or reused without that runtime, and an API change forces it to change.',
    fixes: [
      'Define an interface in domain for what you need, plus the types the business owns.',
      'Implement that interface in data or infrastructure and translate external formats there.',
    ],
    ignoreReason: 'migration in progress, ticket',
    badCode: `// domain/getUser.ts
const user = await fetch('/api/user');`,
    goodCode: `// domain/UserRepository.ts
export interface UserRepository { get(): Promise<User>; }`,
  },
  'react-hooks': {
    why: 'React identifies each hook by call order. If a render skips one, it mixes up state or throws and the screen goes down.',
    fixes: [
      'Move every hook to the top of the component, before any return.',
      'Put the condition inside the hook, not around it.',
      'Always pass a dependency array to effects that change state.',
    ],
    ignoreReason: 'the condition is constant for the whole component lifetime',
    badCode: `if (!open) return null;
const [name, setName] = useState('');`,
    goodCode: `const [name, setName] = useState('');
if (!open) return null;`,
  },
  'bug-risk': {
    why: 'This code compiles but fails with real data: errors nobody sees, rows with swapped state or a stray 0 on screen.',
    fixes: [
      'Handle every promise error with try/catch or .catch(); use void only when ignoring it is intentional.',
      'Use the item id as key, never the position when the list changes.',
      'Create copies of state instead of modifying it.',
    ],
    ignoreReason: 'verified: this case cannot happen',
    badCode: `{items.length && <List />}
saveUser(user);`,
    goodCode: `{items.length > 0 && <List />}
try { await saveUser(user); } catch (e) { showError(e); }`,
  },
  'security': {
    why: 'An attacker can use this pattern to run scripts in your users’ session or to obtain credentials.',
    fixes: [
      'Render plain text or sanitize the HTML with DOMPurify.',
      'Keep the session in an HttpOnly cookie set by the server.',
      'Keep secrets on the server, without public prefixes.',
    ],
    ignoreReason: 'own content, no user data',
    badCode: `<div dangerouslySetInnerHTML={{ __html: comment }} />`,
    goodCode: `<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(comment) }} />`,
  },
  'clean-code': {
    why: 'Hard-to-read code is where bugs hide: the more branches, parameters and copies there are, the easier it is to break something unnoticed.',
    fixes: [
      'Extract each step into its own named function.',
      'Use early returns instead of nesting.',
      'Group parameters in an object and replace any with the real type.',
    ],
    ignoreReason: 'to be split, ticket',
    badCode: `function price(a: any, b, c, d, e) { if (a) { if (b) { /* … */ } } }`,
    goodCode: `function price({ item, discount }: PriceInput): number {
  if (!item) return 0;
  return applyDiscount(item.cost, discount);
}`,
  },
  'unused-export': {
    why: 'An export nobody imports suggests that something else depends on it, so nobody dares to change or delete it.',
    fixes: [
      'Remove the export keyword if it is only used inside the file.',
      'Delete it if nothing uses it any more.',
    ],
    ignoreReason: 'used by another package in this repository',
    badCode: `export const formatPrice = (n: number) => \`$\${n}\`; // nobody imports it`,
    goodCode: `const formatPrice = (n: number) => \`$\${n}\`;`,
  },
  'contracts': {
    why: 'The route breaks something this project promised for all of them. It is exactly what gets forgotten when you add a route or ask an AI for one.',
    fixes: [
      'Validate the data on the route with zValidator, or with schema.parse() before using it.',
      'Register the middleware with use() before the route: in Hono, order matters.',
      'If the route must be public, add it to except in the contract.',
    ],
    ignoreReason: 'webhook with a verified signature',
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
    why: 'This test stays green even when the code is broken, so the safety it gives is not real.',
    fixes: [
      'Compare the real result with the exact value you expect.',
      'Mock only the dependencies, never the code you want to test.',
      'Break the code on purpose: if the test stays green, it is not useful.',
    ],
    ignoreReason: 'only checks that it does not throw',
    badCode: `it('creates the user', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toBeDefined();
});`,
    goodCode: `it('creates the user', async () => {
  const user = await createUser({ name: 'Ana' });
  expect(user).toEqual({ id: 1, name: 'Ana' });
});`,
  },
  'broken-flow': {
    why: 'It compiles and looks fine, but it does not work on the phone: the screen does not exist, a permission is missing or the route never runs. This is what AI tools miss most.',
    fixes: [
      'Register the screen in the navigator before navigating to it.',
      'Install the package or declare the permission the library needs.',
      'Put specific routes before the ones with parameters.',
    ],
    ignoreReason: 'another module registers the screen at startup',
    badCode: `navigation.navigate('OrderDetail'); // nobody registers OrderDetail`,
    goodCode: `<Stack.Screen name="OrderDetail" component={OrderDetailScreen} />
// …
navigation.navigate('OrderDetail');`,
  },
  'api-calls': {
    why: 'The app requests a route the backend does not have, so it always gets an error and the screen stays empty.',
    fixes: [
      'Fix the address or the method in the app.',
      'Create the route in the backend if it does not exist yet.',
    ],
    ignoreReason: 'another service publishes this route',
    badCode: `fetch(\`\${API}/api/order\`);      // the backend has /api/orders`,
    goodCode: `fetch(\`\${API}/api/orders\`);`,
  },
  'unfinished': {
    why: 'The control looks finished, but tapping it does nothing. People using the app think it is broken.',
    fixes: [
      'Connect the button to its real action.',
      'Remove or disable it until the feature exists.',
    ],
    ignoreReason: 'only stops the tap from reaching the background',
    badCode: `<Pressable onPress={() => {}}><Text>Pay</Text></Pressable>`,
    goodCode: `<Pressable onPress={() => pay(order)}><Text>Pay</Text></Pressable>`,
  },
  'release-ready': {
    why: 'Fine while you develop, but not for release: an address on your computer, the debug key or a route open to anyone.',
    fixes: [
      'Use the public address outside __DEV__.',
      'Sign the release build with your own key.',
      'Require a session on routes that change data.',
    ],
    ignoreReason: 'public route on purpose',
    badCode: `const API = 'http://localhost:3000';`,
    goodCode: `const API = __DEV__ ? 'http://localhost:3000' : 'https://api.myapp.com';`,
  },
};
