/** Grafo de dependencias con d3: simulación, zoom, arrastre y tooltip. */
export const GRAPH_SCRIPT = `
const graphEl = byId('graph');
const svg = d3.select(graphEl).append('svg');
const zoomLayer = svg.append('g');

const defs = svg.append('defs');
for (const [id, color] of [['arrow', 'var(--edge)'], ['arrow-violation', 'var(--violation)']]) {
  defs.append('marker')
    .attr('id', id).attr('viewBox', '0 -4 8 8').attr('refX', 8)
    .attr('markerWidth', 7).attr('markerHeight', 7).attr('orient', 'auto')
    .append('path').attr('d', 'M0,-4L8,0L0,4').attr('fill', color);
}

const link = zoomLayer.append('g').selectAll('line').data(links).join('line')
  .attr('stroke', (d) => d.violation ? 'var(--violation)' : 'var(--edge)')
  .attr('stroke-width', (d) => d.violation ? 2.5 : 1.2)
  .attr('stroke-opacity', (d) => d.violation ? 0.95 : 0.65)
  .attr('marker-end', (d) => d.violation ? 'url(#arrow-violation)' : 'url(#arrow)');

const node = zoomLayer.append('g').selectAll('circle').data(nodes).join('circle')
  .attr('r', radiusOf)
  .attr('fill', colorOf)
  .attr('stroke', dirtyStroke)
  .attr('stroke-width', dirtyWidth);

const simulation = d3.forceSimulation(nodes)
  .force('link', d3.forceLink(links).id((d) => d.path).distance(70))
  .force('charge', d3.forceManyBody().strength(-220))
  .force('center', d3.forceCenter())
  .force('collide', d3.forceCollide().radius((d) => radiusOf(d) + 4));

// La arista termina en el borde del nodo destino, para que la flecha se vea.
function arrowTip({ source, target }) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const distance = Math.hypot(dx, dy) || 1;
  const pad = radiusOf(target) + 3;
  return { x: target.x - (dx / distance) * pad, y: target.y - (dy / distance) * pad };
}
simulation.on('tick', () => {
  link.each(function (d) {
    const tip = arrowTip(d);
    d3.select(this).attr('x1', d.source.x).attr('y1', d.source.y).attr('x2', tip.x).attr('y2', tip.y);
  });
  node.attr('cx', (d) => d.x).attr('cy', (d) => d.y);
});

function resize() {
  const { width, height } = graphEl.getBoundingClientRect();
  svg.attr('viewBox', [-width / 2, -height / 2, width, height]);
}
resize();
window.addEventListener('resize', resize);

const zoomBehavior = d3.zoom().scaleExtent([0.3, 5]).on('zoom', (e) => zoomLayer.attr('transform', e.transform));
svg.call(zoomBehavior);
byId('reset-zoom').addEventListener('click', () => {
  svg.transition().duration(350).call(zoomBehavior.transform, d3.zoomIdentity);
});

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
  const violations = el('span', count > 0 ? 'viol' : '', count === 1 ? labels.oneViolation : count + labels.violations);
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

function highlightNode(filePath) {
  const isActive = (d) => d.path === filePath;
  node
    .attr('opacity', (d) => isActive(d) ? 1 : 0.25)
    .attr('stroke', (d) => isActive(d) ? 'var(--ink)' : dirtyStroke(d))
    .attr('stroke-width', (d) => isActive(d) ? 3 : dirtyWidth(d))
    .attr('r', (d) => isActive(d) ? radiusOf(d) * 1.6 : radiusOf(d));
  link.attr('opacity', (d) => isActive(d.source) || isActive(d.target) ? 1 : 0.15);
}

function clearHighlight() {
  node.attr('opacity', 1).attr('stroke', dirtyStroke).attr('stroke-width', dirtyWidth).attr('r', radiusOf);
  link.attr('opacity', 1);
}

const LINK_OPACITY = [0.06, 0.35, 0.95];
function focusNodes(paths) {
  const isFocused = (d) => paths.has(d.path);
  node
    .attr('opacity', (d) => isFocused(d) ? 1 : 0.12)
    .attr('r', (d) => isFocused(d) ? radiusOf(d) * 1.15 : radiusOf(d));
  link.attr('opacity', (d) => LINK_OPACITY[Number(isFocused(d.source)) + Number(isFocused(d.target))]);
}
`;
