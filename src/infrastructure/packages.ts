import * as fs from 'fs';
import * as path from 'path';

/** Lo que declara un package.json, con la carpeta en la que está. */
export interface PackageManifest {
  dir: string;
  name?: string;
  /** Todas sus dependencias, también las de desarrollo y las opcionales */
  dependencies: Set<string>;
}

const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/** null si no hay package.json en la carpeta o no se puede leer. */
export function readManifest(dir: string): PackageManifest | null {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file)) return null;
  try {
    const raw: Record<string, unknown> = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const names = FIELDS.flatMap((field) => Object.keys(raw?.[field] ?? {}));
    return { dir, name: typeof raw?.name === 'string' ? raw.name : undefined, dependencies: new Set(names) };
  } catch {
    return null; // package.json malformado: se trata como si no existiera
  }
}

/** Los package.json que gobiernan un archivo, del más cercano a la raíz. */
export function createManifestFinder(root: string): (relPath: string) => PackageManifest[] {
  const cache = new Map<string, PackageManifest[]>();
  const from = (dir: string): PackageManifest[] => {
    const cached = cache.get(dir);
    if (cached) return cached;
    const own = readManifest(dir);
    // `autopsia scan src/`: el package.json está un nivel arriba.
    const above = dir === root ? readManifest(path.dirname(root)) : null;
    const isTop = dir === root || path.dirname(dir) === dir;
    const rest = isTop ? above && !own ? [above] : [] : from(path.dirname(dir));
    const found = [...(own ? [own] : []), ...rest];
    cache.set(dir, found);
    return found;
  };
  return (relPath) => from(path.dirname(path.join(root, relPath)));
}
