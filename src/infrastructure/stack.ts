import * as fs from 'fs';
import * as path from 'path';
import { Technology, TechnologyGroup } from '../domain/types';

/** Lo que se reconoce por el paquete que instala, de lo más importante a lo menos. */
const KNOWN: [group: TechnologyGroup, name: string, packages: string[]][] = [
  ['framework', 'Expo', ['expo']], ['framework', 'React Native', ['react-native']],
  ['framework', 'Next.js', ['next']], ['framework', 'Astro', ['astro']], ['framework', 'Nuxt', ['nuxt']], ['framework', 'Remix', ['@remix-run/react']],
  ['framework', 'NestJS', ['@nestjs/core']], ['framework', 'Hono', ['hono']], ['framework', 'Express', ['express']], ['framework', 'Fastify', ['fastify']],
  ['framework', 'Electron', ['electron']], ['framework', 'React', ['react']], ['framework', 'Preact', ['preact']], ['framework', 'Solid', ['solid-js']], ['framework', 'Vue', ['vue']], ['framework', 'Svelte', ['svelte']], ['framework', 'Angular', ['@angular/core']],
  ['data', 'Prisma', ['@prisma/client', 'prisma']], ['data', 'Drizzle', ['drizzle-orm']], ['data', 'TypeORM', ['typeorm']], ['data', 'Mongoose', ['mongoose']],
  ['data', 'Supabase', ['@supabase/supabase-js']], ['data', 'Firebase', ['firebase', '@react-native-firebase/app', 'firebase-admin']],
  ['data', 'Redis', ['ioredis', 'redis', '@upstash/redis']], ['data', 'BullMQ', ['bullmq']],
  ['tool', 'Better Auth', ['better-auth']], ['tool', 'Redux Toolkit', ['@reduxjs/toolkit']], ['tool', 'Zustand', ['zustand']],
  ['tool', 'TanStack Query', ['@tanstack/react-query']], ['tool', 'Tailwind CSS', ['tailwindcss']], ['tool', 'NativeWind', ['nativewind']],
  ['tool', 'Vite', ['vite']], ['tool', 'Vitest', ['vitest']], ['tool', 'Jest', ['jest']], ['tool', 'Playwright', ['playwright', '@playwright/test']],
  ['tool', 'TypeScript', ['typescript']],
];
/** Ya se entiende con el framework que lo contiene. */
const IMPLIED: Record<string, string[]> = { React: ['React Native', 'Next.js', 'Remix', 'Expo'], Express: ['NestJS'], Vite: ['Astro', 'Nuxt'], Vue: ['Nuxt'], TypeScript: [] };
const WORKSPACES = ['apps', 'packages', 'services'];

interface Manifest {
  dir: string;
  ranges: Record<string, string>;
}

function readJson(file: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
  } catch {
    return undefined; // no existe o está a medio escribir
  }
}

function manifestIn(dir: string): Manifest[] {
  const json = readJson(path.join(dir, 'package.json'));
  return json ? [{ dir, ranges: { ...(json.devDependencies as object), ...(json.dependencies as object) } }] : [];
}

/** El package.json de la raíz y los de cada parte de un monorepo. */
function manifestsOf(root: string): Manifest[] {
  const parts = WORKSPACES.flatMap((folder) => {
    const dir = path.join(root, folder);
    return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => path.join(dir, name)) : [];
  });
  return [root, ...parts].flatMap(manifestIn);
}

/** `11.1.3` instalada o `^11.0.0` pedida: con el número mayor basta, salvo en 0.x. */
function versionOf(name: string, { dir, ranges }: Manifest): string | undefined {
  const installed = readJson(path.join(dir, 'node_modules', name, 'package.json'))?.version;
  const [, major, minor] = /(\d+)(?:\.(\d+))?/.exec(typeof installed === 'string' ? installed : ranges[name]) ?? [];
  if (major === undefined) return undefined;
  return major === '0' && minor ? `0.${minor}` : major;
}

function mobilePlatforms(root: string): string[] {
  return [...(fs.existsSync(path.join(root, 'ios')) ? ['iOS'] : []), ...(fs.existsSync(path.join(root, 'android')) ? ['Android'] : [])];
}

/** Tecnologías que usa el proyecto, según lo que tiene instalado. */
export function technologiesOf(root: string): Technology[] {
  const manifests = manifestsOf(root);
  const found = KNOWN.flatMap(([group, name, packages]): Technology[] => {
    for (const manifest of manifests) {
      const used = packages.find((candidate) => candidate in manifest.ranges);
      if (!used) continue;
      const version = versionOf(used, manifest);
      const platforms = name === 'React Native' ? mobilePlatforms(root) : [];
      return [{ name, group, ...(version && { version }), ...(platforms.length > 0 && { platforms }) }];
    }
    return [];
  });
  const names = new Set(found.map(({ name }) => name));
  return found.filter(({ name }) => !IMPLIED[name]?.some((container) => names.has(container)));
}
