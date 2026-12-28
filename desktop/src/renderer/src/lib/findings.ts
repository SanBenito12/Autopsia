import { groupFindings, publishingFindings } from '@core/domain/verdict';
import type { FindingGroup, ScanOk, Violation, Weight } from '@shared/types';
import { keyOf } from './judgement';

export const KINDS = {
  layers: ['dependency-direction', 'direct-data-access', 'forbidden-external', 'circular-deps', 'feature-boundaries', 'domain-purity'],
  bugs: ['broken-flow', 'api-calls', 'runtime-safety', 'react-hooks', 'bug-risk', 'contracts'],
  security: ['security'],
  speed: ['memory-leak', 'render-bottleneck', 'scrollview-map', 'flatlist-performance'],
  release: ['unfinished', 'release-ready'],
  tests: ['test-quality'],
  tidy: ['component-size', 'clean-code', 'unused-export'],
} as const satisfies Record<string, readonly string[]>;
export type Kind = keyof typeof KINDS;

export interface Filters {
  query: string;
  kind: Kind | null;
  flow: string | null;
  layer: string | null;
}
export const NO_FILTERS: Filters = { query: '', kind: null, flow: null, layer: null };
export const countActive = ({ kind, flow, layer }: Filters): number => [kind, flow, layer].filter(Boolean).length;

export type SectionId = Weight | 'accepted';
export interface Row {
  key: string;
  title: string;
  group: FindingGroup;
  /** Alguien ya lo miró y dijo que estaba bien */
  isAccepted: boolean;
}
export interface Section {
  id: SectionId;
  rows: Row[];
  total: number;
}

function matcher({ result, titles }: ScanOk, { query, kind, flow, layer }: Filters): (violation: Violation) => boolean {
  const text = query.trim().toLowerCase();
  const layers = new Map(result.graph.map((node) => [node.path, node.layer]));
  const flows = result.readiness?.flowByFile ?? {};
  const rules: readonly string[] | null = kind && KINDS[kind];
  const isFound = ({ rule, file, message, detail = '', diagnostic }: Violation): boolean =>
    [rule, file, message, detail, titles[diagnostic?.message.code ?? rule] ?? ''].some((part) => part.toLowerCase().includes(text));
  return (violation) =>
    (!rules || rules.includes(violation.rule)) && (!flow || flows[violation.file] === flow) &&
    (!layer || layers.get(violation.file) === layer) && (!text || isFound(violation));
}

const countOf = (rows: Row[]): number => rows.reduce((total, { group }) => total + group.violations.length, 0);

/** Los hallazgos en el orden en que conviene leerlos; los repetidos, en una sola fila. */
export function sectionsOf(scan: ScanOk, filters: Filters): Section[] {
  const matches = matcher(scan, filters);
  const rowsOf = (violations: Violation[], isAccepted: boolean): Row[] => groupFindings(violations.filter(matches))
    .map((group) => ({ key: `${isAccepted ? 'accepted|' : ''}${keyOf(group)}`, title: scan.titles[group.code] ?? group.code, group, isAccepted }));
  // Un secreto aceptado mientras se desarrolla sigue impidiendo publicar
  const counted = publishingFindings(scan.result);
  const fresh = rowsOf(counted, false);
  const isCounted = new Set(counted);
  const weights: Weight[] = ['blocks', 'review', 'later'];
  return [
    ...weights.map((id) => ({ id, rows: fresh.filter(({ group }) => group.weight === id) })),
    { id: 'accepted' as const, rows: rowsOf((scan.result.tolerated ?? []).filter((violation) => !isCounted.has(violation)), true) },
  ].filter(({ rows }) => rows.length > 0).map((section) => ({ ...section, total: countOf(section.rows) }));
}
