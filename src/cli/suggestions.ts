import { CommanderError } from 'commander';
import { t } from '../shared/i18n';

/** Dos: cambiar el orden de dos letras ("scna") ya cuenta doble. */
const MAX_TYPOS = 2;

/** Letras que hay que añadir, quitar o cambiar para pasar de una palabra a otra. */
function editDistance(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (let i = 1; i <= from.length; i++) {
    const next = [i];
    for (let j = 1; j <= to.length; j++) {
      const isSame = from[i - 1] === to[j - 1];
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (isSame ? 0 : 1)));
    }
    row = next;
  }
  return row[to.length];
}

/** El comando más parecido a lo que se escribió, si de verdad se parece. */
export function closestCommand(typed: string, commands: string[]): string | undefined {
  const [best] = commands
    .map((name) => ({ name, distance: editDistance(typed.toLowerCase(), name) }))
    .sort((a, b) => a.distance - b.distance);
  return best && best.distance <= MAX_TYPOS && best.distance < best.name.length - 1 ? best.name : undefined;
}

const didYouMean = (suggestion: string | undefined): string => suggestion ? ` ${t('cli.didYouMean', { p0: suggestion })}` : '';

/** `autopsia scna`: ni comando ni carpeta. */
export const unknownCommand = (typed: string, commands: string[]): string => {
  const closest = closestCommand(typed, commands);
  return `${t('cli.unknownCommand', { p0: typed })}${didYouMean(closest && `autopsia ${closest}`)}\n${t('cli.seeHelp', { p0: 'autopsia --help' })}`;
};

const MESSAGES = {
  'commander.unknownOption': 'cli.unknownOption',
  'commander.missingArgument': 'cli.missingArgument',
  'commander.optionMissingArgument': 'cli.missingValue',
} as const;

const isKnown = (code: string): code is keyof typeof MESSAGES => code in MESSAGES;

/** Commander solo explica los errores en inglés: se rescatan de su mensaje la parte escrita mal y la sugerencia. */
export function parseErrorText({ code, message }: CommanderError, command: string): string {
  const typed = message.match(/'([^']+)'/)?.[1] ?? '';
  const suggestion = message.match(/Did you mean (?:one of )?(.+?)\?/)?.[1];
  const reason = isKnown(code) ? t(MESSAGES[code], { p0: typed }) : t('cli.parseError');
  return `${reason}${didYouMean(suggestion)}\n${t('cli.seeHelp', { p0: `${command} --help` })}`;
}
