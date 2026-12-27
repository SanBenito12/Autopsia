import chalk from 'chalk';
import * as fs from 'fs';
import * as path from 'path';
import { generateHtml, openInBrowser } from '../api';
import { ScanResult } from '../domain/types';
import { githubSummary } from '../presentation/github';
import { t } from '../shared/i18n';

export const VERSION: string = require('../../package.json').version;

export const writeJson = (file: string, value: unknown): void => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');

/** writeSync: process.exit no espera a que stdout termine de vaciarse en un pipe. */
export function writeStdout(text: string): void {
  const buffer = Buffer.from(text);
  let offset = 0;
  while (offset < buffer.length) {
    try {
      offset += fs.writeSync(process.stdout.fd, buffer, offset);
    } catch (error) {
      const isBusy = error instanceof Error && 'code' in error && error.code === 'EAGAIN';
      if (!isBusy) throw error;
    }
  }
}

export function writeHtml(result: ScanResult, file: string): void {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, generateHtml(result), 'utf-8');
  console.log(chalk.gray(t('viewer.saved', { p0: file })));
  console.log(`${chalk.cyan(t('viewer.clickable', { p0: `file://${target}` }))}\n`);
}

export function openReport(file: string): void {
  const target = path.resolve(file);
  openInBrowser(target, () => console.log(chalk.yellow(t('viewer.openError', { p0: target }))));
}

/** El resumen del job es un extra: si GitHub no deja escribirlo, el escaneo sigue. */
export function writeGitHubSummary(result: ScanResult, file = process.env.GITHUB_STEP_SUMMARY): void {
  if (!file) return;
  try {
    fs.appendFileSync(file, githubSummary(result), 'utf-8');
  } catch (error) {
    console.error(chalk.yellow(error instanceof Error ? error.message : String(error)));
  }
}
