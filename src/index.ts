#!/usr/bin/env node
import './cli/compile-cache';
import { isLocale, requestedLanguage, systemLanguage } from './cli/language';
import { VERSION } from './cli/output';
import { createProgram, reportFailure } from './cli/program';
import { registerDoctor, registerInit, registerSetupCi, registerVerify } from './cli/project-commands';
import { registerProgress, registerReady } from './cli/progress-command';
import { registerRelease } from './cli/release-command';
import { registerScan } from './cli/scan-command';
import { registerAccept, registerCi, registerCompare, registerDefault, registerView, registerWatch } from './cli/shortcuts';
import { registerTests } from './cli/tests-command';
import { setLocale, t } from './shared/i18n';

// El idioma se decide antes que nada: la propia ayuda va traducida.
const fallback = systemLanguage({
  isTerminal: process.stdout.isTTY === true,
  env: process.env,
  system: Intl.DateTimeFormat().resolvedOptions().locale,
});
const language = requestedLanguage(process.argv.slice(2), fallback);
if (isLocale(language)) setLocale(language);

const program = createProgram(VERSION, fallback);
// En el orden en que se necesitan; la ayuda los muestra igual.
const COMMANDS = [
  registerDefault, registerView, registerWatch, registerAccept, registerCompare, registerCi, registerSetupCi,
  registerInit, registerDoctor, registerProgress, registerVerify, registerReady, registerRelease, registerTests, registerScan,
];
for (const register of COMMANDS) register(program);

if (isLocale(language)) {
  program.parseAsync().catch((error: unknown) => { process.exitCode = reportFailure(error, program); });
} else {
  console.error(t('cli.invalidLang'));
  program.outputHelp();
  process.exitCode = 2;
}
