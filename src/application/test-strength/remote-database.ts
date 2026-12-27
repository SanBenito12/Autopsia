import { ProjectFolder } from '../ports';

/** Lo primero que se encuentra gana, como hace dotenv en modo test. */
const ENV_FILES = ['.env.test.local', '.env.test', '.env.local', '.env'];
const DATABASE = /^(postgres(ql)?|mysql|mariadb|mongodb(\+srv)?|rediss?|libsql|sqlserver|mssql|cockroachdb):\/\//i;
const HOSTED = /^https?:\/\/[^/]*\.(supabase\.co|upstash\.io|turso\.io|neon\.tech|firebaseio\.com)\b/i;
const LOCAL = /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal$)|\.(local|localhost|test)$/i;

export type Environment = Record<string, string | undefined>;

export interface RemoteDatabase {
  name: string;
  host: string;
}

function readEnv(folder: ProjectFolder, file: string): [string, string][] {
  if (!folder.isFile(file)) return [];
  return [...folder.readText(file).matchAll(/^\s*(?:export\s+)?(\w+)\s*=\s*["']?([^"'\s#]*)/gm)].map(([, name, value]) => [name, value]);
}

/** Un servicio de docker se llama por su nombre, sin puntos. */
const isRemote = (host: string): boolean => host.includes('.') && !LOCAL.test(host);

/** Base de datos fuera de este equipo que usarían los tests. Nunca devuelve la dirección completa: lleva la contraseña. */
export function findRemoteDatabase(folder: ProjectFolder, env: Environment): RemoteDatabase | undefined {
  const values = new Map(Object.entries(env));
  for (const [name, value] of ENV_FILES.flatMap((file) => readEnv(folder, file))) if (!values.has(name)) values.set(name, value);
  for (const [name, value = ''] of values) {
    if (!DATABASE.test(value) && !HOSTED.test(value)) continue;
    const host = /:\/\/(?:[^@/]*@)?([^:/?,]+)/.exec(value)?.[1] ?? '';
    if (isRemote(host)) return { name, host };
  }
  return undefined;
}
