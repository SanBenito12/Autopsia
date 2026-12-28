import chalk from 'chalk';
import * as path from 'path';
import { scanProject, setAccepted } from '../api';
import { Violation } from '../domain/types';
import { publishingFindings } from '../domain/verdict';
import { present, t } from '../shared/i18n';
import { RUN } from '../shared/i18n/command';
import { printScanError, ScanOptions } from './scan-command';

const posix = (file: string): string => file.replace(/\\/g, '/');

/** `src/app.ts:12` es esa línea; `src/app.ts`, todo el archivo. */
function isAt(place: string): (violation: Violation) => boolean {
  const [, file, line] = /^(.+?)(?::(\d+))?$/.exec(path.posix.normalize(posix(place))) ?? [];
  return (violation) => posix(violation.file) === file && (line === undefined || violation.line === Number(line));
}

/** Aceptado o no, un secreto o un botón a medias sigue impidiendo publicar. */
const stillBlocks = (violation: Violation): boolean => publishingFindings({ violations: [], tolerated: [violation] }).length > 0;

/** `accept --only`: acepta lo que alguien ya revisó, sin aceptar lo demás. */
export function acceptOnly(scanPath: string, place: string, { config, tsconfig }: Pick<ScanOptions, 'config' | 'tsconfig'>): number {
  const root = path.resolve(scanPath);
  const outcome = scanProject(root, { config, tsconfig, detect: true });
  if (!outcome.ok) {
    printScanError(outcome.error, scanPath);
    return 2;
  }
  const found = outcome.result.violations.filter(isAt(place));
  if (found.length === 0) {
    console.error(chalk.red(t('baseline.nothingAt', { p0: place, p1: RUN })));
    return 1;
  }
  for (const violation of found) {
    setAccepted(root, violation, true);
    console.log(chalk.green(t('baseline.accepted', { p0: present(violation).message })));
    if (stillBlocks(violation)) console.log(chalk.gray(t('baseline.stillBlocks')));
  }
  return 0;
}
