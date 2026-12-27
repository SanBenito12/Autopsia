import * as path from 'path';
import { Command, ProjectFolder } from '../ports';
import { TestScript } from '../verify/commands';

export interface TestRunner {
  /** true si puede ejecutar solo los tests que usan un archivo. */
  isFocused: boolean;
  commandFor(files: string[]): Command;
}

const FOCUSED = {
  vitest: { bin: 'vitest/vitest.mjs', args: (files: string[]) => ['related', ...files, '--run', '--bail=1', '--coverage.enabled=false'] },
  jest: { bin: 'jest/bin/jest.js', args: (files: string[]) => ['--bail', '--coverage=false', '--findRelatedTests', ...files] },
};

/** Opciones cuyo valor va separado por un espacio. */
const WITH_VALUE = /^(-c|--(config|project|projects|pool|environment|env|maxWorkers|minWorkers|testTimeout|hookTimeout|setupFilesAfterEach|selectProjects))$/;
const DROPPED = /^--(coverage|passWithNoTests|run$|bail|ci$|reporter)/;

/** Opciones propias del script, o undefined si no es una llamada sencilla al ejecutor. */
function ownFlags(words: string[]): string[] | undefined {
  const flags: string[] = [];
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (!word.startsWith('-')) return undefined;
    if (DROPPED.test(word)) continue;
    flags.push(word);
    if (WITH_VALUE.test(word) && words[index + 1] !== undefined) flags.push(words[++index]);
  }
  return flags;
}

/** El ejecutor puede estar en la carpeta del proyecto o en la raíz del monorepo. */
const locate = (project: ProjectFolder, bin: string): string | undefined =>
  ['', '..', '../..', '../../..'].map((up) => path.join(project.root, up, 'node_modules', bin)).find((file) => project.exists(file));

function focusedRunner(project: ProjectFolder, body: string): TestRunner | undefined {
  // Variables delante (`NODE_ENV=test jest`): los ejecutores ya ponen la suya.
  const words = body.trim().replace(/^(cross-env\s+)?(NODE_ENV=\w+\s+)?/, '').split(/\s+/);
  if (/[&|;<>$`"']/.test(body)) return undefined;
  const [name, ...rest] = words;
  if (name !== 'vitest' && name !== 'jest') return undefined;
  const { bin, args } = FOCUSED[name];
  const file = locate(project, bin);
  const flags = ownFlags(rest[0] === 'run' && name === 'vitest' ? rest.slice(1) : rest);
  if (!file || !flags) return undefined;
  return { isFocused: true, commandFor: (files) => ({ label: name, program: 'node', args: [file, ...flags, ...args(files)] }) };
}

/** Con Vitest o Jest se ejecutan solo los tests relacionados; con otros, el script completo. */
export const createTestRunner = (project: ProjectFolder, { body, command }: TestScript): TestRunner =>
  focusedRunner(project, body) ?? { isFocused: false, commandFor: () => command };
