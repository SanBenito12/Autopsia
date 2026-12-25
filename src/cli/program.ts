import { Command, CommanderError, Help } from 'commander';
import { t } from '../shared/i18n';

/** Ayuda traducida: Commander solo sabe escribir los títulos en inglés. */
function formatHelp(command: Command, helper: Help): string {
  const section = (title: string, entries: [string, string][]): string[] =>
    entries.length > 0 ? [`${title}:`, ...entries.map(([term, description]) => `  ${term}  ${description}`), ''] : [];
  const options = [...helper.visibleOptions(command), ...helper.visibleGlobalOptions(command)];
  return [
    `${t('cli.usage')}: ${helper.commandUsage(command)}`,
    '',
    command.description(),
    '',
    ...section(t('cli.arguments'), helper.visibleArguments(command).map((a) => [a.name(), a.description])),
    ...section(t('cli.options'), options.map((o) => [o.flags, o.description])),
    ...section(t('cli.commands'), helper.visibleCommands(command).map((c) => [helper.subcommandTerm(c), c.description()])),
  ].join('\n');
}

export function createProgram(version: string): Command {
  return new Command()
    .exitOverride()
    .configureOutput({ outputError: () => {} })
    .helpOption('-h, --help', t('cli.help'))
    .addHelpCommand('help [command]', t('cli.help'))
    .configureHelp({ showGlobalOptions: true, formatHelp })
    .name('autopsia')
    .option('--lang <language>', t('cli.lang'), 'en')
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
  console.error(t('cli.parseError'));
  program.outputHelp();
  return error.exitCode;
}
