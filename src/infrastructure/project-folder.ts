import * as fs from 'fs';
import * as path from 'path';
import { ProjectFolder } from '../application/ports';

/** Carpeta real en disco. */
export function openFolder(root: string): ProjectFolder {
  const at = (target: string): string => path.resolve(root, target);
  const stat = (target: string): fs.Stats | undefined => fs.statSync(at(target), { throwIfNoEntry: false });
  const isDirectory = (target: string): boolean => stat(target)?.isDirectory() ?? false;
  const names = (target: string, isWanted: (entry: fs.Dirent) => boolean): string[] =>
    isDirectory(target) ? fs.readdirSync(at(target), { withFileTypes: true }).filter(isWanted).map((entry) => entry.name).sort() : [];

  return {
    root,
    isDirectory,
    isFile: (target) => stat(target)?.isFile() ?? false,
    exists: (target) => fs.existsSync(at(target)),
    folders: (target) => names(target, (entry) => entry.isDirectory()),
    files: (target) => names(target, (entry) => entry.isFile()),
    readText: (target) => fs.readFileSync(at(target), 'utf-8'),
    writeText: (target, text) => {
      fs.mkdirSync(path.dirname(at(target)), { recursive: true });
      fs.writeFileSync(at(target), text, 'utf-8');
    },
    remove: (target) => fs.rmSync(at(target), { force: true }),
  };
}
