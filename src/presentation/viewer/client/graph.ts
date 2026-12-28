/** Grafo de dependencias con d3: una isla por capa, zoom, arrastre y tooltip. */
export const GRAPH_SCRIPT = `
const graphEl = byId('graph');
const svg = d3.select(graphEl).append('svg');
const zoomLayer = svg.append('g');

const defs = svg.append('defs');
for (const [id, color] of [['arrow', 'var(--edge)'], ['arrow-violation', 'var(--violation)']]) {
  defs.append('marker')
    .attr('id', id).attr('viewBox', '0 -4 8 8').attr('refX', 8)
    .attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto')
    .append('path').attr('d', 'M0,-4L8,0L0,4').attr('fill', color);
}

const link = zoomLayer.append('g').selectAll('line').data(links).join('line')
  .attr('stroke', (d) => d.violation ? 'var(--violation)' : 'var(--edge)')
  .attr('stroke-width', (d) => d.violation ? 2 : 1)
  .attr('stroke-dasharray', (d) => d.violation ? '6 4' : null)
  .attr('marker-end', (d) => d.violation ? 'url(#arrow-violation)' : 'url(#arrow)');

const node = zoomLayer.append('g').selectAll('circle').data(nodes).join('circle')
  .attr('r', radiusOf)
  .attr('fill', colorOf)
  .attr('stroke', dirtyStroke)
  .attr('stroke-width', dirtyWidth);

// Cada capa tiene su zona, repartida en una elipse; lo que no tiene capa va al centro.
function zoneOf(d) {
  if (!d.layer || layers.length < 2) return { x: 0, y: 0 };
  const angle = (layers.indexOf(d.layer) / layers.length) * 2 * Math.PI - Math.PI / 2;
  const spread = 120 + Math.sqrt(nodes.length) * 26;
  return { x: Math.cos(angle) * spread * 1.5, y: Math.sin(angle) * spread };
}

// En proyectos pequeños los archivos se separan para que quepan todos los nombres.
const FEW_NODES = 40;
const nameOf = (d) => d.path.split(/[\\\\/]/).pop();
const personalSpace = (d) => nodes.length < FEW_NODES ? nameOf(d).length * 3.8 : radiusOf(d) + 4;

const simulation = d3.forceSimulation(nodes)
  .force('link', d3.forceLink(links).id((d) => d.path).distance(60).strength((d) => d.source.layer === d.target.layer ? 0.3 : 0.02))
  .force('charge', d3.forceManyBody().strength(-110))
  .force('x', d3.forceX((d) => zoneOf(d).x).strength(0.2))
  .force('y', d3.forceY((d) => zoneOf(d).y).strength(0.2))
  .force('collide', d3.forceCollide().radius(personalSpace))
  .stop()
  .tick(280);

// La arista termina en el borde del nodo destino, para que la flecha se vea.
function arrowTip({ source, target }) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distance = Math.hypot(dx, dy) || 1;
  const pad = radiusOf(target) + 3;
  return { x: target.x - (dx / distance) * pad, y: target.y - (dy / distance) * pad };
}

// Los nombres viven fuera del zoom: siempre se leen al mismo tamaño.
const LETTER_WIDTH = 7.3;
const LINE_HEIGHT = 16;
const byImportance = [...nodes].sort((a, b) =>
  Number(violationsByFile.has(b.path)) - Number(violationsByFile.has(a.path)) || radiusOf(b) - radiusOf(a));
const layerName = svg.append('g').selectAll('text').data(layers.filter((layer) => result.filesByLayer[layer] > 0)).join('text')
  .attr('class', 'layer-name').attr('text-anchor', 'middle').attr('fill', (layer) => layerColor.get(layer)).text((layer) => layer);
const fileName = svg.append('g').selectAll('text').data(byImportance).join('text')
  .attr('class', (d) => violationsByFile.has(d.path) ? 'file-name dirty' : 'file-name').attr('text-anchor', 'middle').text(nameOf);

let view = d3.zoomIdentity;
let isFaded = () => false;

const overlaps = (a, b) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < LINE_HEIGHT;
const isNamed = (d) => !isFaded(d) && (nodes.length < FEW_NODES || view.k > 1.2 || (violationsByFile.has(d.path) && view.k > 0.6));

function layerBox(layer) {
  const files = nodes.filter((d) => d.layer === layer);
  return {
    x: view.applyX(d3.mean(files, (d) => d.x)),
    y: view.applyY(d3.min(files, (d) => d.y - radiusOf(d))) - 30,
    width: layer.length * 8,
  };
}

// Encima del punto o debajo; si taparía a otro nombre más importante, se oculta.
function placeName(d, taken) {
  if (!isNamed(d)) return undefined;
  const gap = radiusOf(d) * view.k + 6;
  return [-gap, gap + 10]
    .map((offset) => ({ x: view.applyX(d.x), y: view.applyY(d.y) + offset, width: nameOf(d).length * LETTER_WIDTH }))
    .find((box) => !taken.some((other) => overlaps(box, other)));
}

function drawNames() {
  const taken = [];
  layerName.each(function (layer) {
    const box = layerBox(layer);
    taken.push(box);
    d3.select(this).attr('x', box.x).attr('y', box.y);
  });
  fileName.each(function (d) {
    const box = placeName(d, taken);
    if (box) taken.push(box);
    d3.select(this).style('display', box ? '' : 'none').attr('x', box ? box.x : 0).attr('y', box ? box.y : 0);
  });
}

function draw() {
  link.each(function (d) {
    const tip = arrowTip(d);
    d3.select(this).attr('x1', d.source.x).attr('y1', d.source.y).attr('x2', tip.x).attr('y2', tip.y);
  });
  node.attr('cx', (d) => d.x).attr('cy', (d) => d.y);
  drawNames();
}
simulation.on('tick', draw);

const zoomBehavior = d3.zoom().scaleExtent([0.15, 5]).on('zoom', (e) => {
  view = e.transform;
  zoomLayer.attr('transform', view);
  drawNames();
});
svg.call(zoomBehavior);

// Encaja todo el grafo dejando sitio a los nombres, los controles y la leyenda.
function fittedView() {
  const { width, height } = graphEl.getBoundingClientRect();
  const [x0, x1] = d3.extent(nodes, (d) => d.x);
  const [y0, y1] = d3.extent(nodes, (d) => d.y);
  const scale = Math.min(1.7, (width - 180) / Math.max(x1 - x0, 1), (height - 190) / Math.max(y1 - y0, 1));
  return d3.zoomIdentity.translate(width / 2, height / 2).scale(Math.max(0.15, scale)).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
}
function fit(duration) {
  if (nodes.length > 0) svg.transition().duration(duration).call(zoomBehavior.transform, fittedView());
}
draw();
fit(0);
window.addEventListener('resize', () => fit(0));
byId('reset-zoom').addEventListener('click', () => fit(350));

function holdAt(d, x, y) {
  d.fx = x;
  d.fy = y;
}
node.call(d3.drag()
  .on('start', (e, d) => {
    if (!e.active) simulation.alphaTarget(0.3).restart();
    holdAt(d, d.x, d.y);
  })
  .on('drag', (e, d) => holdAt(d, e.x, e.y))
  .on('end', (e, d) => {
    if (!e.active) simulation.alphaTarget(0);
    holdAt(d, null, null);
  }));

const tooltip = byId('tooltip');
function showTooltip(d) {
  const count = violationsByFile.get(d.path) ?? 0;
  const layer = el('span', '', d.layer ?? labels.unlayered);
  layer.style.color = colorOf(d);
  const violations = el('span', count > 0 ? 'viol' : '', count === 1 ? labels.oneProblem : count + ' ' + labels.problems);
  tooltip.replaceChildren(el('div', 'path', d.path), el('div', 'sub', layer, violations));
  tooltip.style.opacity = '1';
}
function moveTooltip(e) {
  const pad = 14;
  const box = tooltip.getBoundingClientRect();
  tooltip.style.left = Math.min(e.clientX + pad, window.innerWidth - box.width - 8) + 'px';
  tooltip.style.top = Math.min(e.clientY + pad, window.innerHeight - box.height - 8) + 'px';
}
node
  .on('mouseenter', (e, d) => showTooltip(d))
  .on('mousemove', moveTooltip)
  .on('mouseleave', () => { tooltip.style.opacity = '0'; });

// El archivo elegido y sus vecinos conservan el nombre.
function highlightNode(filePath) {
  const isActive = (d) => d.path === filePath;
  const near = new Set(links.filter((d) => isActive(d.source) || isActive(d.target)).flatMap((d) => [d.source.path, d.target.path]));
  isFaded = (d) => !isActive(d) && !near.has(d.path);
  node
    .attr('opacity', (d) => isFaded(d) ? 0.2 : 1)
    .attr('stroke', (d) => isActive(d) ? 'var(--ink)' : dirtyStroke(d))
    .attr('stroke-width', (d) => isActive(d) ? 3 : dirtyWidth(d));
  link.attr('opacity', (d) => isActive(d.source) || isActive(d.target) ? 1 : 0.12);
  drawNames();
}

function clearHighlight() {
  isFaded = () => false;
  node.attr('opacity', 1).attr('stroke', dirtyStroke).attr('stroke-width', dirtyWidth);
  link.attr('opacity', 1);
  drawNames();
}

const LINK_OPACITY = [0.06, 0.35, 0.95];
function focusNodes(paths) {
  const isFocused = (d) => paths.has(d.path);
  isFaded = (d) => !isFocused(d);
  node.attr('opacity', (d) => isFocused(d) ? 1 : 0.12);
  link.attr('opacity', (d) => LINK_OPACITY[Number(isFocused(d.source)) + Number(isFocused(d.target))]);
  drawNames();
}
`;
