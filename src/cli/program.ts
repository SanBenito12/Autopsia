import { Command, CommanderError, Help } from 'commander';
import { t } from '../shared/i18n';
import { parseErrorText } from './suggestions';

/** Ayuda traducida: Commander solo sabe escribir los títulos en inglés. */
function formatHelp(command: Command, helper: Help): string {
  const options = [...helper.visibleOptions(command), ...helper.visibleGlobalOptions(command)];
  const sections: [string, [string, string][]][] = [
    [t('cli.commands'), helper.visibleCommands(command).map((c) => [helper.subcommandTerm(c).replace(' [options]', ''), c.description()])],
    [t('cli.arguments'), helper.visibleArguments(command).map((a) => [a.name(), a.description])],
    [t('cli.options'), options.map((o) => [o.flags, o.description])],
  ];
  const width = Math.max(...sections.flatMap(([, entries]) => entries.map(([term]) => term.length)));
  const section = ([title, entries]: [string, [string, string][]]): string[] =>
    entries.length > 0 ? [`${title}:`, ...entries.map(([term, text]) => `  ${term.padEnd(width)}  ${text}`), ''] : [];
  const usage = command.parent ? helper.commandUsage(command) : t('cli.rootUsage');
  return [`${t('cli.usage')}: ${usage}`, '', command.description(), '', ...sections.flatMap(section)].join('\n');
}

export function createProgram(version: string, language: string): Command {
  return new Command()
    .exitOverride()
    .configureOutput({ outputError: () => {} })
    .helpOption('-h, --help', t('cli.help'))
    .addHelpCommand('help [command]', t('cli.help'))
    .configureHelp({ showGlobalOptions: true, formatHelp })
    .name('autopsia')
    .option('--lang <language>', t('cli.lang'), language)
    .description(t('cli.description'))
    .version(version, '-V, --version', t('cli.version'))
    .addHelpText('after', t('cli.examples'));
}

/** Código de salida de un error: 0 para --help y --version, que Commander también lanza. */
export function reportFailure(error: unknown, program: Command): number {
  if (!(error instanceof CommanderError)) {
    console.error(t('cli.failed', { p0: error instanceof Error ? error.message : String(error) }));
    return 2;
  }
  if (error.exitCode === 0) return 0;
  const running = program.commands.find((command) => command.name() === program.args[0]);
  console.error(parseErrorText(error, running ? `autopsia ${running.name()}` : 'autopsia'));
  return error.exitCode;
}
