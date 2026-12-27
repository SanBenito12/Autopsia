/** Lo que se abre al pedirlo: aciertos y capas. También la leyenda del mapa. */
export const EXTRAS_SCRIPT = `
function foldedSection(id, title, count, ...content) {
  const summary = el('summary', '', el('span', '', title), el('span', 'count', count));
  const details = el('details', 'section ' + id, summary, ...content);
  byId('sections').append(details);
  return details;
}

function strengthItem(text) {
  return el('li', '', text);
}

function layerRow([layer, percent]) {
  const files = result.filesByLayer[layer] ?? 0;
  const isUnknown = files === 0 || result.analysis?.complete === false;
  const dot = el('i');
  dot.style.background = layerColor.get(layer);
  return el('tr', '', el('th', '', dot, layer), el('td', '', String(files)), el('td', '', isUnknown ? '—' : percent + '%'));
}

function layersTable() {
  const head = el('tr', '', el('td'), el('td', '', labels.files), el('td', '', labels.clean));
  return el('table', '', el('thead', '', head), el('tbody', '', ...Object.entries(result.healthByLayer).map(layerRow)));
}

if (strengths.length > 0) foldedSection('strengths', labels.strengths, String(strengths.length), el('ul', '', ...strengths.map(strengthItem)));
if (layers.length > 0) foldedSection('layers', labels.layers, String(layers.length), layersTable());

function legendRow(swatchClass, color, text) {
  const swatch = el('i', swatchClass);
  if (color) swatch.style.background = color;
  byId('legend').append(el('span', '', swatch, text));
}
for (const layer of layers) legendRow('dot', layerColor.get(layer), layer);
if (hasUnlayered) legendRow('dot', UNLAYERED, labels.unlayered);
if (violationEdges.length > 0) legendRow('line', '', labels.badImport);
`;
