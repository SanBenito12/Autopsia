import * as d3 from 'd3';
import { basename, layerColor } from '../lib/layers';
import { applyFilter, GraphFilter, GraphLink, GraphModel, GraphNode, islandCenters, Point, radiusOf } from './model';

type Svg = d3.Selection<SVGSVGElement, unknown, null, undefined>;
type Group = d3.Selection<SVGGElement, unknown, null, undefined>;
interface Circle extends Point { r: number }
interface Box extends Point { width: number }

/** El layout se precalcula para que el grafo aparezca ya asentado. */
const SETTLING_TICKS = 320;
const TRANSITION_MS = 450;
/** En grafos pequeños los archivos se separan lo bastante para que quepan todos los nombres. */
const FEW_NODES = 40;
/** Medidas aproximadas de un nombre a 12 px, en píxeles de pantalla. */
const LETTER_WIDTH = 6.4;
const LINE_HEIGHT = 15;
/** Hueco para los controles (arriba), la leyenda (abajo) y las etiquetas de cada capa. */
const MARGIN = { top: 96, bottom: 64, side: 72 };

export interface Scene {
  /** Encaja el grafo entero en la vista */
  reset(): void;
  focus(id: string): void;
  filter(filter: GraphFilter): void;
  destroy(): void;
}

const place = ({ x = 0, y = 0 }: GraphNode): Point => ({ x, y });
const textWidth = (text: string): number => text.length * LETTER_WIDTH;
const overlaps = (a: Box, b: Box): boolean =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < LINE_HEIGHT;

function drawDefs(svg: Svg): void {
  const defs = svg.append('defs');
  for (const [id, color] of [['arrow', 'var(--rule-strong)'], ['arrow-v', 'var(--error)']]) {
    defs.append('marker').attr('id', id).attr('viewBox', '0 -4 8 8').attr('refX', 7).attr('markerWidth', 5).attr('markerHeight', 5)
      .attr('orient', 'auto').append('path').attr('d', 'M0,-4L8,0L0,4').attr('fill', color);
  }
  const glow = defs.append('filter').attr('id', 'glow').attr('x', '-100%').attr('y', '-100%').attr('width', '300%').attr('height', '300%');
  glow.append('feGaussianBlur').attr('stdDeviation', 3.5).attr('result', 'blur');
  const merge = glow.append('feMerge');
  merge.append('feMergeNode').attr('in', 'blur');
  merge.append('feMergeNode').attr('in', 'SourceGraphic');
}

/** Curva suave: el punto de control se separa en perpendicular y la punta queda en el borde del destino. */
function curve({ source, target }: GraphLink): string {
  const from = place(source);
  const to = place(target);
  const control = { x: (from.x + to.x) / 2 - (to.y - from.y) * 0.12, y: (from.y + to.y) / 2 + (to.x - from.x) * 0.12 };
  const dx = to.x - control.x;
  const dy = to.y - control.y;
  const gap = (radiusOf(target) + 2) / (Math.hypot(dx, dy) || 1);
  return `M${from.x},${from.y}Q${control.x},${control.y} ${to.x - dx * gap},${to.y - dy * gap}`;
}

/** Círculo que rodea a los archivos de una capa. */
function haloOf(members: GraphNode[]): Circle {
  const x = d3.mean(members, (n) => place(n).x) ?? 0;
  const y = d3.mean(members, (n) => place(n).y) ?? 0;
  const reach = d3.max(members, (n) => Math.hypot(place(n).x - x, place(n).y - y) + radiusOf(n)) ?? 0;
  return { x, y, r: members.length > 0 ? reach + 18 : 0 };
}

/** Islas de cada capa. Sus etiquetas viven fuera del zoom para leerse siempre al mismo tamaño. */
function drawHalos(stage: Group, svg: Svg, { layers, nodes }: GraphModel) {
  const members = new Map(layers.map((layer) => [layer, nodes.filter((n) => n.layer === layer)]));
  const color = (layer: string) => layerColor(layers, layer);
  const halos = stage.append('g').selectAll<SVGCircleElement, string>('circle').data(layers).join('circle')
    .attr('class', 'cluster-halo')
    .attr('fill', color).attr('fill-opacity', 0.05)
    .attr('stroke', color).attr('stroke-opacity', 0.3).attr('stroke-dasharray', '2 5');
  const labels = svg.append('g').selectAll<SVGTextElement, string>('text').data(layers).join('text')
    .attr('class', 'cluster-label').attr('text-anchor', 'middle').attr('fill', color);
  labels.append('tspan').text((layer) => layer);
  labels.append('tspan').attr('class', 'cluster-count').attr('dx', 6).text((layer) => String(members.get(layer)?.length ?? 0));

  return (view: d3.ZoomTransform): Box[] => {
    const circles = new Map(layers.map((layer) => [layer, haloOf(members.get(layer) ?? [])]));
    const at = (layer: string): Circle => circles.get(layer) ?? { x: 0, y: 0, r: 0 };
    halos.attr('cx', (l) => at(l).x).attr('cy', (l) => at(l).y).attr('r', (l) => at(l).r);
    const boxes = layers.map((l) => ({ x: view.applyX(at(l).x), y: view.applyY(at(l).y - at(l).r) - 8, width: textWidth(l) + 24 }));
    labels.attr('x', (_, i) => boxes[i].x).attr('y', (_, i) => boxes[i].y);
    return boxes;
  };
}

/**
 * Nombres fuera del zoom: siempre se leen al mismo tamaño. Cada uno va encima de
 * su punto, debajo si no cabe, y se oculta si taparía a otro más importante.
 */
function drawNames(svg: Svg, nodes: GraphNode[]) {
  const names = svg.append('g').selectAll<SVGTextElement, GraphNode>('text')
    .data([...nodes].sort((a, b) => Number(b.bad) - Number(a.bad) || b.degree - a.degree)).join('text')
    .attr('class', (d) => `node-label ${d.bad ? 'bad' : ''}`).attr('text-anchor', 'middle')
    .text((d) => basename(d.id));

  return (view: d3.ZoomTransform, reserved: Box[], isNamed: (node: GraphNode) => boolean): void => {
    const taken = [...reserved];
    names.each(function (d) {
      const { x, y } = place(d);
      const gap = radiusOf(d) * view.k + 6;
      const width = textWidth(basename(d.id));
      const spot = !isNamed(d) ? undefined : [-gap, gap + 9]
        .map((offset): Box => ({ x: view.applyX(x), y: view.applyY(y) + offset, width }))
        .find((box) => !taken.some((other) => overlaps(box, other)));
      if (spot) taken.push(spot);
      d3.select(this).style('display', spot ? '' : 'none').attr('x', spot?.x ?? 0).attr('y', spot?.y ?? 0);
    });
  };
}

function drawFiles(stage: Group, { layers, nodes, links }: GraphModel, onSelect: (id: string) => void) {
  const link = stage.append('g').selectAll<SVGPathElement, GraphLink>('path').data(links).join('path')
    .attr('fill', 'none')
    .attr('stroke', (d) => (d.violation ? 'var(--error)' : 'var(--rule-strong)'))
    .attr('stroke-width', (d) => (d.violation ? 1.8 : 0.8))
    .attr('marker-end', (d) => `url(#${d.violation ? 'arrow-v' : 'arrow'})`)
    .attr('class', (d) => `g-link ${d.violation ? 'violation' : ''}`);
  // Las violaciones van encima del resto de aristas
  link.filter((d) => d.violation).raise();
  const ring = stage.append('g').selectAll<SVGCircleElement, GraphNode>('circle').data(nodes.filter((n) => n.bad)).join('circle')
    .attr('class', 'g-ring').attr('r', radiusOf);
  const node = stage.append('g').selectAll<SVGCircleElement, GraphNode>('circle').data(nodes).join('circle')
    .attr('r', radiusOf)
    .attr('fill', (d) => (d.bad ? 'var(--error)' : layerColor(layers, d.layer)))
    .attr('stroke', 'var(--surface)').attr('stroke-width', 1.5)
    .attr('filter', (d) => (d.bad ? 'url(#glow)' : null))
    .attr('class', 'g-node')
    .style('cursor', 'pointer')
    .on('click', (event: MouseEvent, d) => { event.stopPropagation(); onSelect(d.id); });
  node.append('title').text((d) => d.id);

  const move = (): void => {
    link.attr('d', curve);
    node.attr('cx', (d) => place(d).x).attr('cy', (d) => place(d).y);
    ring.attr('cx', (d) => place(d).x).attr('cy', (d) => place(d).y);
  };
  return { link, ring, node, move };
}

function simulate({ layers, nodes, links }: GraphModel, width: number, height: number): d3.Simulation<GraphNode, GraphLink> {
  const centerOf = islandCenters(layers, width, height);
  const personalSpace = (d: GraphNode) => nodes.length < FEW_NODES ? textWidth(basename(d.id)) / 2 : radiusOf(d) + 3;
  return d3.forceSimulation<GraphNode, GraphLink>(nodes)
    .force('link', d3.forceLink<GraphNode, GraphLink>(links).distance(42)
      .strength(({ source, target }) => (source.layer === target.layer ? 0.35 : 0.02)))
    .force('charge', d3.forceManyBody().strength(-90))
    .force('collide', d3.forceCollide<GraphNode>().radius(personalSpace))
    .force('x', d3.forceX<GraphNode>((d) => centerOf(d).x).strength(0.2))
    .force('y', d3.forceY<GraphNode>((d) => centerOf(d).y).strength(0.2))
    .stop()
    .tick(SETTLING_TICKS);
}

function draggable(simulation: d3.Simulation<GraphNode, GraphLink>): d3.DragBehavior<SVGCircleElement, GraphNode, GraphNode | d3.SubjectPosition> {
  const hold = (d: GraphNode, x: number | null | undefined, y: number | null | undefined) => { d.fx = x; d.fy = y; };
  return d3.drag<SVGCircleElement, GraphNode>()
    .on('start', (event, d) => { if (!event.active) simulation.alphaTarget(0.3).restart(); hold(d, d.x, d.y); })
    .on('drag', (event, d) => hold(d, event.x, event.y))
    .on('end', (event, d) => { if (!event.active) simulation.alphaTarget(0); hold(d, null, null); });
}

/** Zoom que encaja todos los nodos dejando libres los márgenes. */
function fitTransform(nodes: GraphNode[], width: number, height: number): d3.ZoomTransform {
  const [x0 = 0, x1 = 0] = d3.extent(nodes, (n) => place(n).x);
  const [y0 = 0, y1 = 0] = d3.extent(nodes, (n) => place(n).y);
  const free = { width: width - MARGIN.side * 2, height: height - MARGIN.top - MARGIN.bottom };
  const scale = Math.min(1.6, free.width / Math.max(x1 - x0, 1), free.height / Math.max(y1 - y0, 1));
  return d3.zoomIdentity.translate(width / 2, MARGIN.top + free.height / 2).scale(Math.max(0.2, scale)).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
}

/** Construye el grafo una vez por escaneo; los filtros solo cambian atributos. */
export function createScene(element: SVGSVGElement, model: GraphModel, onSelect: (id: string | null) => void): Scene {
  const svg = d3.select(element);
  svg.selectAll('*').remove();
  const { width, height } = element.getBoundingClientRect();
  drawDefs(svg);
  const stage = svg.append('g');
  const placeHalos = drawHalos(stage, svg, model);
  const { link, ring, node, move } = drawFiles(stage, model, onSelect);
  const placeNames = drawNames(svg, model.nodes);
  const simulation = simulate(model, width, height);
  node.call(draggable(simulation));

  let view = d3.zoomIdentity;
  let isFaded = (_: GraphNode) => false;
  const hasFewNodes = model.nodes.length < FEW_NODES;
  const isNamed = (d: GraphNode) => !isFaded(d) && (hasFewNodes || view.k > 1.15 || (d.bad && view.k > 0.6));
  const annotate = () => placeNames(view, placeHalos(view), isNamed);
  const draw = () => { move(); annotate(); };
  const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([0.2, 4]).on('zoom', ({ transform }: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
    view = transform;
    stage.attr('transform', transform.toString());
    annotate();
  });
  const zoomTo = (transform: d3.ZoomTransform) => { svg.transition().duration(TRANSITION_MS).call(zoom.transform, transform); };

  simulation.on('tick', draw);
  draw();
  svg.call(zoom).on('dblclick.zoom', null).on('click', () => onSelect(null));
  if (model.nodes.length > 0) svg.call(zoom.transform, fitTransform(model.nodes, width, height));

  return {
    reset: () => { if (model.nodes.length > 0) zoomTo(fitTransform(model.nodes, width, height)); },
    focus: (id) => {
      const target = model.byId.get(id);
      if (!target) return;
      // La ficha del archivo tapa la derecha: se centra un poco a la izquierda
      zoomTo(d3.zoomIdentity.translate(width / 2 - 150, height / 2).scale(1.6).translate(-place(target).x, -place(target).y));
    },
    filter: (filter) => {
      const { isVisible, isDimmed, isLinkDimmed, isFocusing } = applyFilter(model, filter);
      node.style('display', (d) => (isVisible(d) ? null : 'none')).attr('opacity', (d) => (isDimmed(d) ? 0.18 : 1));
      isFaded = (d) => !isVisible(d) || isDimmed(d);
      annotate();
      ring.style('display', (d) => (isVisible(d) && !isDimmed(d) ? null : 'none'));
      link.style('display', (d) => (isVisible(d.source) && isVisible(d.target) ? null : 'none')).attr('opacity', (d) => (isLinkDimmed(d) ? 0.1 : 1));
      svg.selectAll<SVGElement, string>('.cluster-halo, .cluster-label')
        .style('display', (layer) => (filter.hidden.has(layer) ? 'none' : null)).attr('opacity', isFocusing ? 0.35 : 1);
    },
    destroy: () => { simulation.stop(); },
  };
}
