/** Une tramos de ruta: '/api' + '/' es '/api'. */
export const joinPath = (...parts: string[]): string => `/${parts.flatMap((part) => part.split('/')).filter(Boolean).join('/')}`;

/** Como en Hono: `*` cubre un tramo y, al final, todo lo que cuelgue de él; `/posts/*` incluye `/posts`. */
export function matchesPath(pattern: string, path: string): boolean {
  const source = joinPath(pattern.replace(/\*+/g, '*'))
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*(?!$)/g, '[^/]*')
    .replace(/\/\*$/, '(?:/.*)?');
  return new RegExp(`^${source}$`).test(joinPath(path));
}
