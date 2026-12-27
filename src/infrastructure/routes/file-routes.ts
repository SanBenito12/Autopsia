import * as path from 'path';
import { SourceFile } from 'ts-morph';
import { GUARD_NAME } from '../../domain/rules/open-routes';
import { joinPath } from '../../domain/rules/route-path';
import { RouteEvidence } from '../../domain/types';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
/** `app/api/users/route.ts` (Next), `app/users+api.ts` (Expo Router) y `pages/api/users.ts` (Next antiguo). */
const CONVENTIONS = [
  /(?:^|\/)app\/(.*?)\/?route\.[cm]?[jt]sx?$/,
  /(?:^|\/)app\/(.*?)\+api\.[cm]?[jt]sx?$/,
  /(?:^|\/)pages\/(api\/.*?)\.[cm]?[jt]sx?$/,
];
/** Entrega la petición a un router de Hono: las rutas de verdad son las suyas. */
const DELEGATES = /from ['"]hono\/(vercel|aws-lambda|cloudflare)|\bhandle\(\s*app\b/;

/** `(grupo)` no forma parte de la URL, `[id]` es un parámetro y `[...todo]` cubre lo que cuelgue. */
function urlOf(folders: string): string {
  const parts = folders.split('/').filter((part) => part !== '' && part !== 'index' && !/^\(.*\)$|^@/.test(part));
  return joinPath(...parts.map((part) => part.replace(/^\[{1,2}\.{3}.+\]{1,2}$/, '*').replace(/^\[(.+)\]$/, ':$1')));
}

/** Rutas HTTP que se publican por la ubicación del archivo. */
export function fileRoutes(sf: SourceFile, root: string): RouteEvidence[] {
  const file = path.relative(root, sf.getFilePath()).split(path.sep).join('/');
  const folders = CONVENTIONS.map((pattern) => pattern.exec(file)?.[1]).find((found) => found !== undefined);
  const text = sf.getFullText();
  if (folders === undefined || DELEGATES.test(text)) return [];
  const exported = sf.getExportedDeclarations();
  const methods = METHODS.filter((method) => exported.has(method));
  const declarationOf = (method: string) => exported.get(method)?.[0];
  // `pages/api` atiende todos los métodos con una sola función.
  return (methods.length > 0 ? methods : ['ALL']).map((method) => ({
    router: `${file}#file`,
    method,
    path: urlOf(folders),
    line: declarationOf(method)?.getStartLineNumber() ?? 1,
    middleware: [],
    unvalidated: [],
    // Responder 405 es rechazar el método: no cambia nada.
    ...((GUARD_NAME.test(text) || /\b405\b/.test(declarationOf(method)?.getText() ?? '')) && { checksCaller: true }),
  }));
}
