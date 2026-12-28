import { DiagnosticMessage, MessageKey, MessageParams } from '../shared/i18n';
import { publishedRoutes } from './rules/contracts';
import { ruleLevel, RuleName } from './rules/run';
import { AutopsiaConfig, FileNode, ScanResult } from './types';

interface Evidence {
  graph: FileNode[];
  tests: FileNode[];
  backend: FileNode[];
  config: AutopsiaConfig;
  /** Nadie guardó las capas: respetarlas no es mérito de nadie. */
  isProposal: boolean;
}

type Violations = Pick<ScanResult, 'violations' | 'tolerated'>;

const say = (code: MessageKey, params: MessageParams = {}): DiagnosticMessage => ({ code, params });
const sum = (counts: number[]): number => counts.reduce((total, count) => total + count, 0);

/** Menos código que esto no permite presumir de nada. */
const MIN_FILES = 5;

/**
 * Lo que el proyecto hace bien. Solo se dice con evidencia: la regla tiene que
 * estar activa, haber tenido algo que mirar y no haber encontrado nada.
 */
export function strengthsOf({ violations, tolerated = [] }: Violations, evidence: Evidence): DiagnosticMessage[] {
  const { graph, tests, backend, config, isProposal } = evidence;
  if (graph.length < MIN_FILES) return [];
  const found = [...violations, ...tolerated];
  const isClean = (...rules: RuleName[]) => rules.every((rule) => ruleLevel(config, rule) !== 'off') && !found.some(({ rule }) => rules.includes(rule as RuleName));
  const lacks = (...codes: MessageKey[]) => !found.some(({ diagnostic }) => diagnostic && codes.includes(diagnostic.message.code));

  const routes = publishedRoutes(graph);
  const calls = sum(graph.map(({ apiCalls = [] }) => apiCalls.length));
  const layers = new Set(graph.flatMap(({ layer }) => layer ?? [])).size;
  const testCount = sum(tests.map((file) => file.testCount ?? 0));
  const screens = graph.filter(({ path }) => /\.[jt]sx$/.test(path)).length;

  const checks: [applies: boolean, message: DiagnosticMessage][] = [
    [!isProposal && layers > 1 && isClean('dependency-direction', 'direct-data-access', 'domain-purity'), say('strength.layers', { p0: layers })],
    [routes.length > 0 && isClean('release-ready') && lacks('rule.openRoute', 'rule.openApi'), say('strength.routes', { p0: routes.length })],
    [calls > 0 && backend.length > 0 && isClean('api-calls'), say('strength.calls', { p0: calls })],
    [isClean('security') && lacks('rule.hardcodedSecret', 'rule.insecureTokenStorage'), say('strength.security', { p0: graph.length })],
    [screens >= MIN_FILES && isClean('react-hooks'), say('strength.hooks', { p0: screens })],
    [screens >= MIN_FILES && isClean('unfinished') && isClean('broken-flow'), say('strength.controls', { p0: screens })],
    [graph.length > MIN_FILES && isClean('circular-deps'), say('strength.cycles')],
    [testCount > 0 && isClean('test-quality'), say('strength.tests', { p0: testCount })],
  ];
  return checks.filter(([applies]) => applies).map(([, message]) => message);
}
