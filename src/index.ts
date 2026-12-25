#!/usr/bin/env node
import { isLocale, requestedLanguage } from './cli/language';
import { createProgram, reportFailure } from './cli/program';
import { registerDoctor, registerInit, registerSetupCi, registerVerify } from './cli/project-commands';
import { registerScan, registerView } from './cli/scan-command';
import { setLocale, t } from './shared/i18n';

// El idioma se decide antes que nada: la propia ayuda va traducida.
const language = requestedLanguage(process.argv.slice(2));
if (isLocale(language)) setLocale(language);

const program = createProgram(require('../package.json').version);
for (const register of [registerScan, registerView, registerSetupCi, registerInit, registerVerify, registerDoctor]) register(program);

if (isLocale(language)) {
  program.parseAsync().catch((error: unknown) => { process.exitCode = reportFailure(error, program); });
} else {
  console.error(t('cli.invalidLang'));
  program.outputHelp();
  process.exitCode = 2;
}
