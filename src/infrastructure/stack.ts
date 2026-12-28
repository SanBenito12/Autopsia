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
const USUAL_PARTS = ['apps/*', 'packages/*', 'services/*'];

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

/** Las partes que declara el monorepo: `workspaces` en package.json o `packages` en pnpm-workspace.yaml. */
function declaredParts(root: string): string[] {
  const { workspaces } = readJson(path.join(root, 'package.json')) ?? {};
  const listed = Array.isArray(workspaces) ? workspaces : (workspaces as { packages?: unknown } | undefined)?.packages;
  const file = path.join(root, 'pnpm-workspace.yaml');
  const [, block = ''] = fs.existsSync(file) ? /^packages:[^\n]*\n((?:[ \t]*(?:-|#)[^\n]*(?:\n|$)|[ \t]*\n)*)/m.exec(fs.readFileSync(file, 'utf-8')) ?? [] : [];
  const inYaml = [...block.matchAll(/^[ \t]*-[ \t]*['"]?([^'"#\s]+)/gm)].map(([, part]) => part);
  return [...(Array.isArray(listed) ? listed.filter((part) => typeof part === 'string') : []), ...inYaml].filter((part) => !part.startsWith('!'));
}

/** `web` es una carpeta; `apps/*`, todas las que hay dentro. */
function foldersOf(root: string, part: string): string[] {
  const dir = path.join(root, part.replace(/\/\*+$/, ''));
  if (!part.includes('*')) return [dir];
  return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => path.join(dir, name)) : [];
}

/** El package.json de la raíz y los de cada parte de un monorepo. */
function manifestsOf(root: string): Manifest[] {
  const parts = [...USUAL_PARTS, ...declaredParts(root)].flatMap((part) => foldersOf(root, part));
  return [...new Set([root, ...parts])].flatMap(manifestIn);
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
