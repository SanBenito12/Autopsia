import chalk from 'chalk';
import { initProject } from '../api';
import { ScanSuccess } from '../application/scan';
import { t } from '../shared/i18n';
import { confirm, isInteractive } from './prompt';

/** Qué capas se usaron cuando el proyecto todavía no tiene configuración. */
export function proposalNotice({ proposal, config }: ScanSuccess): string {
  if (proposal === 'no-layers') return chalk.yellow(t('cli.noLayersFound'));
  return chalk.cyan(t('cli.usedDetected', { p0: config.layers.map(({ name }) => name).join(', ') }));
}

/** Ofrece guardar las capas detectadas; sin nadie que conteste, solo dice cómo hacerlo. */
export async function offerToSave({ proposal, result }: ScanSuccess): Promise<void> {
  if (!proposal) return;
  if (!isInteractive()) {
    console.error(chalk.gray(t('cli.saveHint')));
    return;
  }
  const question = proposal === 'no-layers' ? t('cli.askSaveWithoutLayers') : t('cli.askSave');
  if (!await confirm(question)) return;
  const { configPath } = initProject(result.root);
  console.log(chalk.green(t('cli.savedConfig', { p0: configPath })));
}
