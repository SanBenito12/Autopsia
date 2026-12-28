/**
 * Un `.astro` es TypeScript entre `---` y una plantilla. Se convierte en un
 * `.tsx` con las mismas líneas: el código tal cual y, de la plantilla, solo los
 * componentes que usa, para que los imports y los hallazgos sigan en su sitio.
 */
export const ASTRO = /\.astro$/i;
const VIRTUAL = /\.astro\.tsx$/i;
/** Nombre con el que TypeScript ve el archivo, y al revés. */
export const virtualPath = (file: string): string => ASTRO.test(file) ? `${file}.tsx` : file;
export const writtenPath = (file: string): string => VIRTUAL.test(file) ? file.slice(0, -'.tsx'.length) : file;

const FENCE = /^\s*---\s*$/;
const HYDRATED = /\bclient:(load|idle|visible|media|only)\b/;

/** Etiqueta de un componente en la plantilla: `<Counter client:load />`. */
export interface AstroTag {
  name: string;
  line: number;
  isHydrated: boolean;
  /** Directiva escrita: `client:load` */
  directive?: string;
}

export interface AstroPage {
  /** Código de servidor, con las mismas líneas que el archivo. */
  code: string;
  tags: AstroTag[];
  /** Líneas con `set:html` y un valor que no es un texto fijo. */
  rawHtml: { line: number; value: string }[];
  /** Variables que lee un `<script>`, que se ejecuta en el navegador. */
  scriptEnv: { line: number; name: string }[];
  /** `onClick={…}` en una etiqueta de HTML, donde Astro no lo conecta. */
  deadClicks: { line: number; name: string }[];
}

/** Líneas entre los `---`; sin ellos, todo es plantilla. `bodyStart` cuenta las líneas anteriores a la plantilla. */
function split(text: string): { front: string[]; body: string[]; bodyStart: number } {
  const lines = text.split(/\r?\n/);
  const open = lines.findIndex((line) => line.trim() !== '');
  const close = open >= 0 && FENCE.test(lines[open]) ? lines.findIndex((line, index) => index > open && FENCE.test(line)) : -1;
  if (close === -1) return { front: [], body: lines, bodyStart: 0 };
  return { front: lines.slice(open + 1, close), body: lines.slice(close + 1), bodyStart: close + 1 };
}

const withoutNoise = (template: string): string => template
  .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, (block) => block.replace(/[^\n]/g, ' '));

/** Fin de la etiqueta que empieza en `start`, sin confundirse con las llaves de sus atributos. */
function tagEnd(text: string, start: number): number {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '{') depth++;
    if (text[index] === '}') depth--;
    if (text[index] === '>' && depth === 0 && text[index - 1] !== '=') return index;
  }
  return text.length;
}

/** Nombrar los imports que usa la plantilla basta para que TypeScript los siga hasta su origen. */
function usesOf(front: string, template: string): string {
  const imported = [...front.matchAll(/^\s*import\s+([^'"]+?)\s+from\b/gm)].flatMap(([, clause]) => clause.match(/[\w$]+/g) ?? []);
  const written = new Set(template.match(/[\w$]+/g));
  return [...new Set(imported)].filter((name) => written.has(name) && !/^(type|as|from)$/.test(name)).map((name) => `void ${name};`).join(' ');
}

/** El primer uso de cada variable dentro de un `<script>`, sin contar comentarios. Sus atributos (`define:vars`) corren en el servidor. */
function envOfScripts(body: string, lineAt: (index: number) => number): AstroPage['scriptEnv'] {
  const used = [...body.matchAll(/<script\b[\s\S]*?<\/script>/gi)].flatMap((block) => {
    const start = tagEnd(block[0], 0);
    const code = `${' '.repeat(start)}${block[0].slice(start)}`.replace(/\/\*[\s\S]*?\*\/|(?<![:'"`])\/\/.*/g, (comment) => comment.replace(/[^\n]/g, ' '));
    return [...code.matchAll(/\b(?:import\.meta|process)\.env\.(\w+)/g)].map((match) => ({ name: match[1], line: lineAt(block.index + match.index) }));
  });
  return used.filter(({ name }, index) => used.findIndex((other) => other.name === name) === index);
}

/** `<button onClick={…}>`: en un componente es una prop; en una etiqueta de HTML no hace nada. */
function deadClicksIn(template: string, lineAt: (index: number) => number): AstroPage['deadClicks'] {
  return [...template.matchAll(/<([a-z][\w-]*)(?=\s)/g)].flatMap((match) => {
    const name = /\s(on[A-Z]\w*)=\{/.exec(template.slice(match.index, tagEnd(template, match.index)))?.[1];
    return name ? [{ line: lineAt(match.index), name }] : [];
  });
}

export function parseAstro(text: string): AstroPage {
  const { front, body, bodyStart } = split(text);
  const template = withoutNoise(body.join('\n'));
  const lineAt = (index: number): number => bodyStart + template.slice(0, index).split('\n').length;
  const tags = [...template.matchAll(/<([A-Z][\w.]*)/g)].map((match): AstroTag => {
    const attributes = template.slice(match.index, tagEnd(template, match.index));
    const directive = HYDRATED.exec(attributes)?.[0];
    return { name: match[1], line: lineAt(match.index), isHydrated: directive !== undefined, ...(directive && { directive }) };
  });
  const rawHtml = [...template.matchAll(/\bset:html=\{([^}]*)\}/g)].filter((match) => !/^\s*(['"`])[^$]*\1\s*$/.test(match[1]))
    .map((match) => ({ line: lineAt(match.index), value: match[1].trim() }));
  const scriptEnv = envOfScripts(body.join('\n').replace(/<!--[\s\S]*?-->/g, (block) => block.replace(/[^\n]/g, ' ')), lineAt);
  return { code: `${'\n'.repeat(Math.max(0, bodyStart - front.length - 1))}${front.join('\n')}\n${usesOf(front.join('\n'), template)}\nexport {};\n`, tags, rawHtml, scriptEnv, deadClicks: deadClicksIn(template, lineAt) };
}
