import { ProjectFolder } from '../ports';

const DOMAIN_FORBIDDEN = ['react', 'react-native', 'axios', '@supabase'];
const DEFAULT_DATA_ACCESS = ['axios', '@supabase/supabase-js', '@react-native-async-storage/async-storage'];

/** Librería de datos → prefijo que el dominio tiene prohibido importar. */
const KNOWN_PACKAGES: Record<string, string> = {
  axios: 'axios',
  '@supabase/supabase-js': '@supabase',
  '@react-native-async-storage/async-storage': '@react-native-async-storage',
  'react-native-mmkv': 'react-native-mmkv',
  'expo-sqlite': 'expo-sqlite',
  'expo-secure-store': 'expo-secure-store',
  '@apollo/client': '@apollo',
  'graphql-request': 'graphql-request',
  ky: 'ky',
  '@trpc/client': '@trpc',
  firebase: 'firebase',
  '@react-native-firebase/app': '@react-native-firebase',
  '@react-native-firebase/firestore': '@react-native-firebase',
  '@react-native-firebase/auth': '@react-native-firebase',
  '@react-native-firebase/database': '@react-native-firebase',
  '@nozbe/watermelondb': '@nozbe/watermelondb',
  realm: 'realm',
  'drizzle-orm': 'drizzle-orm',
  'aws-amplify': 'aws-amplify',
  '@prisma/client': '@prisma',
  pg: 'pg',
  postgres: 'postgres',
  mysql2: 'mysql2',
  'better-sqlite3': 'better-sqlite3',
  '@libsql/client': '@libsql',
  '@neondatabase/serverless': '@neondatabase',
  '@planetscale/database': '@planetscale',
  '@vercel/postgres': '@vercel/postgres',
  '@upstash/redis': '@upstash',
  redis: 'redis',
  ioredis: 'ioredis',
  mongodb: 'mongodb',
  mongoose: 'mongoose',
  typeorm: 'typeorm',
  sequelize: 'sequelize',
  knex: 'knex',
  kysely: 'kysely',
};

export function installedPackages(project: ProjectFolder): Set<string> {
  if (!project.isFile('package.json')) return new Set();
  try {
    const { dependencies, devDependencies } = JSON.parse(project.readText('package.json'));
    return new Set(Object.keys({ ...dependencies, ...devDependencies }));
  } catch {
    return new Set(); // package.json malformado: bastan los valores por defecto
  }
}

export interface DataAccess {
  dataAccessModules: string[];
  domainForbidden: string[];
}

/**
 * Inspecciona package.json del proyecto (si existe) para detectar librerías reales
 * de red, base de datos local o BaaS instaladas por el desarrollador.
 */
export function detectPackageJsonDataAccess(project?: ProjectFolder): DataAccess {
  const installed = project ? installedPackages(project) : new Set<string>();
  const found = Object.keys(KNOWN_PACKAGES).filter((name) => installed.has(name));
  return {
    dataAccessModules: [...new Set([...DEFAULT_DATA_ACCESS, ...found])],
    domainForbidden: [...new Set([...DOMAIN_FORBIDDEN, ...found.map((name) => KNOWN_PACKAGES[name])])],
  };
}
