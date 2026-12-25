import type * as d3 from 'd3';
import type { ScanOk } from '@shared/types';

export interface GraphNode extends d3.SimulationNodeDatum { id: string; layer: string | null; degree: number; bad: boolean }
export interface GraphLink extends d3.SimulationLinkDatum<GraphNode> { source: GraphNode; target: GraphNode; violation: boolean }
export interface Point { x: number; y: number }

export interface GraphModel {
  layers: string[];
  nodes: GraphNode[];
  links: GraphLink[];
  byId: Map<string, GraphNode>;
  /** Archivos con hallazgos o en un extremo de una arista que viola reglas */
  involved: Set<string>;
}

/** Clave de "sin capa" en los filtros. */
export const NO_LAYER = '∅';

export const layerKey = ({ layer }: { layer: string | null }): string => layer ?? NO_LAYER;
export const radiusOf = ({ degree }: GraphNode): number => 3.5 + Math.min(9, Math.sqrt(degree) * 1.6);

export function buildModel({ result, edges }: ScanOk): GraphModel {
  const badFiles = new Set(result.violations.map((v) => v.file));
  const violating = new Set(edges);
  const nodes = result.graph.map((n): GraphNode => ({ id: n.path, layer: n.layer, degree: 0, bad: badFiles.has(n.path) }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = result.graph.flatMap(({ path, internalImports }) => internalImports.flatMap((imported): GraphLink[] => {
    const source = byId.get(path);
    const target = byId.get(imported);
    return source && target ? [{ source, target, violation: violating.has(`${path}|${imported}`) }] : [];
  }));
  for (const { source, target } of links) {
    source.degree++;
    target.degree++;
  }
  const involved = new Set([...badFiles, ...edges.flatMap((edge) => edge.split('|'))]);
  return { layers: Object.keys(result.filesByLayer), nodes, links, byId, involved };
}

/** Cada capa tiene su "isla": centros repartidos en una elipse; lo sin capa va al centro. */
export function islandCenters(layers: string[], width: number, height: number): (node: GraphNode) => Point {
  const middle = { x: width / 2, y: height / 2 };
  const spread = layers.length > 1 ? 0.48 : 0;
  const centers = new Map(layers.map((layer, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / layers.length;
    return [layer, { x: middle.x + Math.cos(angle) * width * spread, y: middle.y + Math.sin(angle) * height * spread }];
  }));
  return ({ layer }) => (layer !== null && centers.get(layer)) || middle;
}

export interface GraphFilter {
  hidden: Set<string>;
  onlyViolations: boolean;
  query: string;
  selected: string | null;
}

/** El archivo elegido y sus vecinos directos en ambos sentidos. */
function neighborhood(links: GraphLink[], selected: string): Set<string> {
  const around = links.flatMap(({ source, target }) => source.id === selected || target.id === selected ? [source.id, target.id] : []);
  return new Set([selected, ...around]);
}

/** Qué se ve y qué se atenúa con los filtros actuales; buscar manda sobre seleccionar. */
export function applyFilter({ links, involved }: GraphModel, { hidden, onlyViolations, query, selected }: GraphFilter) {
  const text = query.trim().toLowerCase();
  const near = selected ? neighborhood(links, selected) : null;
  const isVisible = (d: GraphNode): boolean => !hidden.has(layerKey(d)) && (!onlyViolations || involved.has(d.id));
  const isDimmed = (d: GraphNode): boolean => text ? !d.id.toLowerCase().includes(text) : near !== null && !near.has(d.id);
  const isLinkDimmed = ({ source, target }: GraphLink): boolean =>
    selected ? source.id !== selected && target.id !== selected : text !== '' && isDimmed(source) && isDimmed(target);
  return { isVisible, isDimmed, isLinkDimmed, isFocusing: text !== '' || selected !== null };
}
