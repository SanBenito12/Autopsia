import type { CheckView, CodeSnippetLine, Lang, Violation } from '@shared/types';
import { guideFor } from './guides';

/** Estos problemas son un secreto escrito en el archivo: el código que lo rodea no debe salir del equipo. */
const SECRETS: ReadonlySet<string> = new Set(['rule.hardcodedSecret', 'rule.guessableSecret']);

const isSecret = ({ diagnostic }: Violation): boolean => SECRETS.has(diagnostic?.message.code ?? '');

/** El fragmento, salvo que enseñe un secreto conocido, sea de este problema o de uno vecino. */
export function shareableLines(all: Violation[], { file }: Violation, lines: CodeSnippetLine[]): CodeSnippetLine[] {
  const secrets = all.filter((violation) => violation.file === file && isSecret(violation));
  return secrets.some(({ line }) => !line || lines.some(({ num }) => num === line)) ? [] : lines;
}

/** Más que esto ya no cabe bien en una conversación. */
const MAX_VIOLATIONS = 200;

const TEXTS = {
  es: {
    intro: 'Corrige este hallazgo detectado por Autopsia en el proyecto',
    file: 'Archivo', line: 'línea', rule: 'Regla', issue: 'Problema',
    fixes: 'Cómo debe resolverse', pattern: 'Patrón esperado',
    step: (root: string, title: string) =>
      `En el proyecto \`${root}\`, corrige los siguientes hallazgos de **${title}** detectados por Autopsia sin romper la funcionalidad existente:`,
    check: (root: string, name: string, detail: string) =>
      `En el proyecto \`${root}\` falla **${name}** (${detail}). Corrige la causa en el código, sin desactivar la comprobación ni cambiar lo que exige:`,
  },
  en: {
    intro: 'Fix this finding detected by Autopsia in project',
    file: 'File', line: 'line', rule: 'Rule', issue: 'Issue',
    fixes: 'How to fix', pattern: 'Expected pattern',
    step: (root: string, title: string) =>
      `In project \`${root}\`, fix the following **${title}** findings detected by Autopsia without breaking existing behavior:`,
    check: (root: string, name: string, detail: string) =>
      `In project \`${root}\`, **${name}** fails (${detail}). Fix the cause in the code, without turning the check off or changing what it demands:`,
  },
};

const fence = (code: string): string => `\n\`\`\`tsx\n${code}\n\`\`\``;

export function buildFindingAiPrompt(lang: Lang, root: string, violation: Violation, snippet: CodeSnippetLine[] = []): string {
  const text = TEXTS[lang];
  const { file, line, rule, message, detail } = violation;
  const guide = guideFor(lang, violation);
  const code = snippet.map((l) => `${l.num}${l.active ? ' > ' : '   '}${l.text}`).join('\n');
  return [
    `${text.intro} \`${root}\`:`,
    `- **${text.file}**: \`${file}\`${line ? ` (${text.line} ${line})` : ''}`,
    `- **${text.rule}**: \`${rule}\``,
    `- **${text.issue}**: ${message}${detail ? ` — ${detail}` : ''}`,
    ...(code ? [`${fence(code)}\n`] : []),
    ...(guide ? [`**${text.fixes}**:\n${guide.fixes.map((fix) => `- ${fix}`).join('\n')}`] : []),
    ...(guide?.goodCode ? [`\n**${text.pattern}**:${fence(guide.goodCode)}`] : []),
  ].join('\n');
}

/** Lo que contestó la herramienta del proyecto, para que el asistente vea lo mismo que la persona. */
export const buildCheckAiPrompt = (lang: Lang, root: string, name: string, { detail, output = '' }: CheckView): string =>
  `${TEXTS[lang].check(root, name, detail)}\n\n\`\`\`\n${output}\n\`\`\``;

export function buildStepAiPrompt(lang: Lang, root: string, stepTitle: string, violations: Violation[]): string {
  const rows = violations.slice(0, MAX_VIOLATIONS).map(({ file, line, rule, message, detail }) =>
    `- \`${file}${line ? `:${line}` : ''}\` [\`${rule}\`]: ${message}${detail ? ` (${detail})` : ''}`);
  const rest = violations.length - rows.length;
  return [`${TEXTS[lang].step(root, stepTitle)}\n`, ...rows, ...(rest > 0 ? [`- … (+${rest})`] : [])].join('\n');
}
