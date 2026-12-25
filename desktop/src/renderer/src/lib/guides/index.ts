import type { Lang, Violation } from '@shared/types';
import { en } from './en';
import { es } from './es';
import type { Guide } from './types';

const guides: Record<Lang, Record<string, Guide>> = { es, en };

const crossCutting: Record<Lang, string> = {
  es: 'Esto parece una utilidad transversal (logger, analytics o similar). Lo habitual es una interfaz en domain y un hook como useLogger que la reciba desde la raíz de la app: así el cambio queda en un solo archivo en vez de en cada pantalla.',
  en: 'This looks like a cross-cutting utility (logger, analytics or similar). The usual fix is an interface in domain plus a hook such as useLogger that receives it from the app root, so the coupling lives in one file instead of every screen.',
};

const directFetchHint: Record<Lang, string> = {
  es: 'Esta pantalla o componente llama a fetch() directamente. En flujos como Login o carga de datos, encapsula la petición en un servicio/repositorio de infrastructure o data y expón un caso de uso en domain para poder probar el flujo sin red.',
  en: 'This screen or component calls fetch() directly. In flows like Login or data loading, move the request into an infrastructure/data repository and expose a domain use case so you can test the flow without network calls.',
};

/** Una regla cubre varios problemas: el ejemplo debe ser el del hallazgo, no el genérico. */
const EXAMPLES: { matches: RegExp; badCode: string; goodCode: string }[] = [
  {
    matches: /keyboardavoidingview/,
    badCode: `<View style={styles.form}>\n  <TextInput value={email} />\n  <TextInput value={password} />\n</View>`,
    goodCode: `<KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>\n  <View style={styles.form}>\n    <TextInput value={email} />\n    <TextInput value={password} />\n  </View>\n</KeyboardAvoidingView>`,
  },
  {
    matches: /condición de carrera|race condition/,
    badCode: `useEffect(() => {\n  const load = async () => {\n    const data = await fetchHistory();\n    setHistory(data);\n  };\n  void load();\n}, []);`,
    goodCode: `useEffect(() => {\n  let cancelled = false;\n  const load = async () => {\n    const data = await fetchHistory();\n    if (!cancelled) setHistory(data);\n  };\n  void load();\n  return () => { cancelled = true; };\n}, []);`,
  },
  {
    matches: /http:\/\//,
    badCode: `const API_URL = 'http://api.miapp.com/v1';`,
    goodCode: `const API_URL = 'https://api.miapp.com/v1';`,
  },
];

function hintFor(lang: Lang, { rule, message, detail = '' }: Violation): string | undefined {
  if (rule === 'dependency-direction' && /logger|log\.|analytics|tracking|sentry|crashlytics/i.test(detail)) return crossCutting[lang];
  if (rule === 'direct-data-access' && message.toLowerCase().includes('fetch()')) return directFetchHint[lang];
  return undefined;
}

export function guideFor(lang: Lang, violation: Violation): Guide | null {
  const guide = guides[lang][violation.rule];
  if (!guide) return null;
  const message = violation.message.toLowerCase();
  const example = EXAMPLES.find(({ matches }) => matches.test(message));
  return {
    ...guide,
    hint: hintFor(lang, violation),
    ...(example && { badCode: example.badCode, goodCode: example.goodCode }),
  };
}

export function ignoreComment(lang: Lang, { rule }: Violation): string {
  return `// autopsia-ignore-next-line ${rule} -- ${guides[lang][rule]?.ignoreReason ?? ''}`;
}

export const rulesDocUrl = (lang: Lang, rule: string) =>
  `https://github.com/SanBenito12/Autopsia/blob/main/docs/${lang === 'es' ? 'rules.es.md' : 'rules.md'}#${rule}`;
