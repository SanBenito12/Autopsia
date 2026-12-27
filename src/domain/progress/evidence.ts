import { MessageKey } from '../../shared/i18n';
import { PublishedRoute, publishedRoutes } from '../rules/contracts';
import { FileNode, Violation } from '../types';
import { CheckKind, ProgressCheck } from './types';

/** Avisos que dejan una pieza a medias aunque no sean errores. */
const UNFINISHED_RULES = new Set(['unfinished', 'release-ready']);

const normalizePath = (file: string): string => file.replace(/\\/g, '/').replace(/^\.\//, '');

/** Lo que se sabe del proyecto después de analizarlo. */
export interface ProjectFacts {
  graph: FileNode[];
  tests: FileNode[];
  backend: FileNode[];
  /** Todos los hallazgos, también los aceptados: una deuda tolerada sigue sin estar terminada. */
  violations: Violation[];
}

/** Página de Expo Router o Next: `app/(auth)/login.tsx` y `app/login/page.tsx` son `/login`. */
export function pageOf(file: string): string | undefined {
  const match = /(?:^|\/)(?:app|pages)\/(.+)\.[jt]sx?$/.exec(normalizePath(file));
  if (!match || /(^|\/)(_|\+|api\/)|\/(layout|route|loading|error|not-found|template)$/.test(match[1])) return undefined;
  const parts = match[1].split('/').filter((part) => !/^\(.*\)$|^(index|page)$/.test(part));
  return `/${parts.join('/')}`;
}

export class Evidence {
  private readonly nodes: Map<string, FileNode>;
  private readonly routes: PublishedRoute[];
  private readonly pending = new Map<string, number>();

  constructor(private readonly facts: ProjectFacts) {
    this.nodes = new Map([...facts.graph, ...facts.backend].map((node) => [normalizePath(node.path), node]));
    this.routes = [...publishedRoutes(facts.graph), ...publishedRoutes(facts.backend)];
    for (const { file, rule, severity } of facts.violations) {
      if (severity !== 'error' && !UNFINISHED_RULES.has(rule)) continue;
      const key = normalizePath(file);
      this.pending.set(key, (this.pending.get(key) ?? 0) + 1);
    }
  }

  screenFile(name: string): string | undefined {
    if (name.startsWith('/')) return [...this.nodes.keys()].find((file) => pageOf(file) === name);
    for (const { screens, path } of this.facts.graph) {
      const screen = screens?.registered.find((entry) => entry.name === name);
      if (screen) return this.componentFile(screen.component) ?? normalizePath(screen.file ?? path);
    }
    return undefined;
  }

  /** Un import a través de un index.ts lleva al index: el archivo suele llamarse como el componente. */
  private componentFile(component: string | undefined): string | undefined {
    return component && [...this.nodes.keys()].find((file) => file.split('/').pop()?.replace(/\.[jt]sx?$/, '') === component);
  }

  routeFile(target: string): string | undefined {
    const [method, path] = target.trim().split(/\s+/);
    const isSame = (route: PublishedRoute) => route.fullPath.replace(/:\w+/g, ':') === path?.replace(/:\w+/g, ':');
    const found = this.routes.find((route) => (route.method === method?.toUpperCase() || route.method === 'ALL') && isSame(route));
    return found && normalizePath(found.file);
  }

  hasFile(file: string): boolean {
    return this.nodes.has(normalizePath(file));
  }

  /** La pieza cuenta si existe y su archivo no tiene errores ni partes a medio hacer. */
  judge(kind: CheckKind, target: string, file: string | undefined, absent: MessageKey): ProgressCheck {
    if (file === undefined) return { kind, target, status: 'missing', reason: { code: absent, params: {} } };
    const issues = this.pending.get(normalizePath(file)) ?? 0;
    if (issues === 0) return { kind, target, status: 'done' };
    return { kind, target, status: 'broken', reason: { code: 'progress.hasIssues', params: { p0: issues, p1: normalizePath(file) } } };
  }

  /** Tests que cubren una meta: los indicados, o los que importan alguno de sus archivos. */
  judgeTests(declared: string[] | undefined, files: string[]): ProgressCheck {
    const wanted = new Set(files.map(normalizePath));
    const covering = this.facts.tests.filter(({ path, internalImports }) => declared
      ? declared.some((part) => normalizePath(path).startsWith(normalizePath(part)))
      : internalImports.some((file) => wanted.has(normalizePath(file))));
    const target = declared?.join(', ') ?? '';
    if (covering.length === 0) return { kind: 'test', target, status: 'missing', reason: { code: 'progress.noTest', params: {} } };
    const isUseful = covering.some(({ codeFacts = [] }) => codeFacts.every((fact) => fact.suppressedRules?.length));
    if (isUseful) return { kind: 'test', target, status: 'done' };
    return { kind: 'test', target, status: 'broken', reason: { code: 'progress.hollowTest', params: { p0: normalizePath(covering[0].path) } } };
  }
}
