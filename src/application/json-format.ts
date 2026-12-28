import { ProjectFolder } from './ports';

const FORMATTERS = ['biome.json', 'biome.jsonc', '.prettierrc', '.prettierrc.json', '.prettierrc.js', 'prettier.config.js', 'prettier.config.mjs'];
const DEFAULT_WIDTH = 80;

interface JsonStyle {
  indent: string;
  width: number;
}

/** Sangría del `package.json` y ancho del formateador: los de los archivos que el proyecto ya tiene. */
function styleOf(folder: ProjectFolder): JsonStyle {
  const manifest = folder.isFile('package.json') ? folder.readText('package.json') : '';
  const settings = FORMATTERS.filter((file) => folder.isFile(file)).map((file) => folder.readText(file)).join('\n');
  const [, indent = '  '] = /^\{\r?\n([ \t]+)"/.exec(manifest) ?? [];
  const [, width] = /(?:lineWidth|printWidth)["']?\s*:\s*(\d+)/.exec(settings) ?? [];
  return { indent, width: width ? Number(width) : DEFAULT_WIDTH };
}

const isPlain = (value: unknown): boolean => typeof value !== 'object' || value === null;

/** `used`: lo que ya ocupa su línea, con la coma que venga después. */
function print(value: unknown, { indent, width }: JsonStyle, level: number, used: number): string {
  if (isPlain(value)) return JSON.stringify(value);
  const isList = Array.isArray(value);
  const entries = Object.entries(value as object).filter(([, item]) => item !== undefined);
  const [open, close] = isList ? '[]' : '{}';
  if (entries.length === 0) return `${open}${close}`;
  const inline = isList && value.every(isPlain) ? `[${value.map((item) => JSON.stringify(item)).join(', ')}]` : undefined;
  if (inline && used + inline.length <= width) return inline;
  const pad = indent.repeat(level + 1);
  const tab = indent.startsWith('\t') ? indent.length + 1 : indent.length;
  const lines = entries.map(([key, item], index) => {
    const name = isList ? '' : `${JSON.stringify(key)}: `;
    return `${pad}${name}${print(item, { indent, width }, level + 1, tab * (level + 1) + name.length + (index < entries.length - 1 ? 1 : 0))}`;
  });
  return `${open}\n${lines.join(',\n')}\n${indent.repeat(level)}${close}`;
}

/** JSON escrito como lo dejarían Biome o Prettier: guardar la configuración no debe romper el lint de nadie. */
export const formatJson = (folder: ProjectFolder, value: unknown): string => `${print(value, styleOf(folder), 0, 0)}\n`;
