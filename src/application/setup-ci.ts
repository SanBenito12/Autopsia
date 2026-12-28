import * as path from 'path';
import { RUN } from '../shared/i18n/command';
import { Ports, ProjectFolder } from './ports';

export const WORKFLOW_FILE = '.github/workflows/autopsia.yml';

export interface SetupCiResult {
  status: 'created' | 'exists' | 'preview';
  file: string;
  workflow: string;
  branches: string[];
}

interface Installer {
  /** Pasos previos a Node.js: npm viene con él; los demás, no. */
  setup: string[];
  /** Valor de `cache` en setup-node; sin archivo de bloqueo, setup-node falla. */
  cache?: string;
  install: string;
}

const MAIN_BRANCHES = ['main', 'master', 'production', 'staging', 'development', 'develop', 'dev'];
const DEFAULT_BRANCHES = ['main', 'master', 'develop'];
const DEFAULT_NODE = 24;
const OLDEST_NODE = 22;
const NODE_FILES = ['.nvmrc', '.node-version'];

function manifestOf(project: ProjectFolder): { packageManager?: string; engines?: { node?: string } } {
  try {
    return JSON.parse(project.readText('package.json')) as { packageManager?: string };
  } catch {
    return {}; // sin package.json legible valen los valores por defecto
  }
}

function installerOf(project: ProjectFolder): Installer {
  if (project.isFile('pnpm-lock.yaml')) {
    // Con "packageManager" en package.json, la acción ya sabe qué versión instalar.
    const version = manifestOf(project).packageManager?.startsWith('pnpm@') ? [] : ['        with:', '          version: 10'];
    return { setup: ['      - name: Set up pnpm', '        uses: pnpm/action-setup@v6', ...version, ''], cache: 'pnpm', install: 'pnpm install --frozen-lockfile' };
  }
  if (project.isFile('yarn.lock')) {
    const isModern = project.isFile('.yarnrc.yml');
    return { setup: [], cache: 'yarn', install: isModern ? 'corepack enable && yarn install --immutable' : 'yarn install --frozen-lockfile' };
  }
  if (project.isFile('bun.lock') || project.isFile('bun.lockb')) {
    return { setup: ['      - name: Set up Bun', '        uses: oven-sh/setup-bun@v2', ''], install: 'bun install --frozen-lockfile' };
  }
  return project.isFile('package-lock.json') ? { setup: [], cache: 'npm', install: 'npm ci' } : { setup: [], install: 'npm install' };
}

/** La versión que fija el proyecto o, si no lo hace, una con soporte. */
function nodeLine(project: ProjectFolder): string {
  const file = NODE_FILES.find((name) => project.isFile(name));
  if (file) return `          node-version-file: ${file}`;
  const [, asked] = /(\d+)/.exec(manifestOf(project).engines?.node ?? '') ?? [];
  return `          node-version: ${asked ? Math.max(Number(asked), OLDEST_NODE) : DEFAULT_NODE}`;
}

export function workflowFor(project: ProjectFolder, branches: string[]): string {
  const { setup, cache, install } = installerOf(project);
  const list = `[${branches.join(', ')}]`;
  return [
    'name: Autopsia',
    '',
    'on:',
    '  push:',
    `    branches: ${list}`,
    '  pull_request:',
    `    branches: ${list}`,
    '',
    'permissions:',
    '  contents: read',
    '',
    'jobs:',
    '  autopsia:',
    '    name: Autopsia',
    '    runs-on: ubuntu-latest',
    '',
    '    steps:',
    '      - name: Checkout code',
    '        uses: actions/checkout@v7',
    '        with:',
    '          # The whole history: in a pull request only new problems count.',
    '          fetch-depth: 0',
    '',
    ...setup,
    '      - name: Set up Node.js',
    '        uses: actions/setup-node@v7',
    '        with:',
    nodeLine(project),
    ...(cache ? [`          cache: ${cache}`] : []),
    '',
    '      - name: Install dependencies',
    `        run: ${install}`,
    '',
    '      - name: Run Autopsia',
    `        run: ${RUN} ci --format github --html autopsia-report.html`,
    '',
    '      - name: Upload report',
    '        if: always()',
    '        uses: actions/upload-artifact@v7',
    '        with:',
    '          name: autopsia-report',
    '          path: autopsia-report.html',
    '',
  ].join('\n');
}

/** Ramas principales que existen de verdad en el repositorio. */
function branchesOf(ports: Ports, root: string): string[] {
  const repository = ports.openRepository(root);
  try {
    const found = repository?.branches().filter((name) => MAIN_BRANCHES.includes(name)) ?? [];
    return found.length > 0 ? found : DEFAULT_BRANCHES;
  } finally {
    repository?.close();
  }
}

/** Crea el workflow de GitHub Actions. Nunca sobrescribe uno existente salvo con force=true. */
export function setupCi(ports: Ports, root: string, options: { force?: boolean; dryRun?: boolean } = {}): SetupCiResult {
  const project = ports.openFolder(root);
  const file = path.join(project.root, WORKFLOW_FILE);
  const branches = branchesOf(ports, root);
  const workflow = workflowFor(project, branches);
  if (options.dryRun) return { status: 'preview', file, workflow, branches };
  if (project.exists(WORKFLOW_FILE) && !options.force) return { status: 'exists', file, workflow, branches };
  project.writeText(WORKFLOW_FILE, workflow);
  return { status: 'created', file, workflow, branches };
}
