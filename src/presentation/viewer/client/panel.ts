/** Hallazgos agrupados como en la app, con su buscador. */
export const PANEL_SCRIPT = `
function deselect() {
  document.querySelectorAll('.place.active').forEach((item) => item.classList.remove('active'));
}

function placeItem({ file, line, message, advice }) {
  const item = el('button', 'place', el('span', 'file', file + (line ? ':' + line : '')), el('span', 'message', message));
  item.type = 'button';
  if (advice) item.append(el('span', 'advice', advice));
  item.dataset.file = file;
  item.dataset.text = (file + ' ' + message).toLowerCase();
  item.addEventListener('click', () => {
    deselect();
    item.classList.add('active');
    highlightNode(file);
  });
  return item;
}

function groupItem({ title, rule, advice, places }) {
  const summary = el('summary', '', el('span', '', title), el('span', 'count', String(places.length)));
  const details = el('details', 'group', summary);
  if (advice) details.append(el('p', 'advice', advice));
  details.append(...places.map(placeItem));
  details.dataset.text = (title + ' ' + rule).toLowerCase();
  return details;
}

function findingsSection({ id, title, groups }) {
  const total = groups.reduce((sum, { places }) => sum + places.length, 0);
  const section = foldedSection('found ' + id, title, String(total), ...groups.map(groupItem));
  section.open = id === 'blocks' || id === 'review';
}

const NO_LAYER = '__unlayered__';
const layerFilter = byId('layer-filter');
const searchInput = byId('search-input');
const onlyProblems = byId('only-violations');
const layerByFile = new Map(result.graph.map((node) => [node.path, node.layer ?? NO_LAYER]));
const isInLayer = (file) => !layerFilter.value || layerByFile.get(file) === layerFilter.value;

function layerOption(value, text) {
  const option = el('option', '', text);
  option.value = value;
  return option;
}
layerFilter.append(...layers.map((layer) => layerOption(layer, layer)));
if (hasUnlayered) layerFilter.append(layerOption(NO_LAYER, labels.unlayered));

// Oculta lo que no coincide y devuelve cuántos sitios quedan a la vista.
function filterGroup(group, text) {
  const isWhole = group.dataset.text.includes(text);
  const places = [...group.querySelectorAll('.place')];
  for (const place of places) place.hidden = !isInLayer(place.dataset.file) || !(isWhole || place.dataset.text.includes(text));
  const visible = places.filter((place) => !place.hidden).length;
  group.querySelector('.count').textContent = String(visible);
  group.hidden = visible === 0;
  return visible;
}

function filterSection(section, text) {
  const visible = [...section.querySelectorAll('.group')].reduce((total, group) => total + filterGroup(group, text), 0);
  section.querySelector('.count').textContent = String(visible);
  section.hidden = visible === 0;
  if (text && visible > 0) section.open = true;
  return visible;
}

const matchesMap = (text) => (file) => isInLayer(file.path) && (!onlyProblems.checked || violationsByFile.has(file.path)) &&
  (!text || file.path.toLowerCase().includes(text));

function applyFilters() {
  const text = searchInput.value.trim().toLowerCase();
  const isFiltering = text !== '' || layerFilter.value !== '';
  if (isFiltering || onlyProblems.checked) focusNodes(new Set(nodes.filter(matchesMap(text)).map((file) => file.path)));
  else clearHighlight();
  const visible = [...document.querySelectorAll('.found')].reduce((total, section) => total + filterSection(section, text), 0);
  const empty = isFiltering ? labels.noMatches : labels.nothing;
  byId('no-matches').textContent = visible === 0 ? empty : '';
}

sections.forEach(findingsSection);
byId('sections').append(...document.querySelectorAll('.section:not(.found)'));
searchInput.addEventListener('input', applyFilters);
layerFilter.addEventListener('change', applyFilters);
onlyProblems.addEventListener('change', applyFilters);

// Elegir un punto lleva a su primer hallazgo.
node.style('cursor', 'pointer').on('click', (event, file) => {
  event.stopPropagation();
  deselect();
  highlightNode(file.path);
  const items = [...document.querySelectorAll('.place')].filter((item) => item.dataset.file === file.path && !item.hidden);
  for (const item of items) item.classList.add('active');
  for (const parent of [items[0]?.closest('.section'), items[0]?.closest('.group')]) if (parent) parent.open = true;
  items[0]?.scrollIntoView({ block: 'nearest' });
});
svg.on('click', () => {
  deselect();
  applyFilters();
});
applyFilters();
`;
