/** Panel lateral: violaciones agrupadas por regla y filtros. */
export const PANEL_SCRIPT = `
const panel = byId('violations');

function deselect() {
  document.querySelectorAll('.violation-item.active').forEach((item) => item.classList.remove('active'));
}

function violationItem(violation) {
  const item = el('button', 'violation-item', el('div', 'file', violation.file), el('div', 'msg', violation.message));
  item.type = 'button';
  if (violation.detail) item.append(el('div', 'detail', '↳ ' + violation.detail));
  item.dataset.file = violation.file;
  item.addEventListener('click', () => {
    deselect();
    item.classList.add('active');
    highlightNode(violation.file);
  });
  return item;
}

function ruleGroup(rule) {
  const violations = result.violations.filter((violation) => violation.rule === rule);
  const name = el('div', 'rule-name', el('span', '', rule), el('span', 'count', String(violations.length)));
  return el('div', 'rule-group', name, ...violations.map(violationItem));
}

const rules = new Set(result.violations.map((violation) => violation.rule));
panel.append(...[...rules].map(ruleGroup));
if (rules.size === 0) {
  const isComplete = result.analysis?.complete !== false;
  panel.append(el('div', isComplete ? 'clean' : 'incomplete', isComplete ? labels.clean : labels.incomplete));
}

const NO_LAYER = '__unlayered__';
const layerFilter = byId('layer-filter');
const searchInput = byId('search-input');
const onlyViolations = byId('only-violations');

function layerOption(value, text) {
  const option = el('option', '', text);
  option.value = value;
  return option;
}
layerFilter.append(...layers.map((layer) => layerOption(layer, layer)));
if (hasUnlayered) layerFilter.append(layerOption(NO_LAYER, labels.unlayered));

function matchesFilter(file) {
  const layer = file.layer ?? NO_LAYER;
  return file.path.toLowerCase().includes(searchInput.value.trim().toLowerCase()) &&
    (!layerFilter.value || layerFilter.value === layer) &&
    (!onlyViolations.checked || violationsByFile.has(file.path));
}

// Oculta lo que no coincide y devuelve cuántas violaciones quedan a la vista.
function filterGroup(group, paths) {
  const items = [...group.querySelectorAll('.violation-item')];
  const visible = items.filter((item) => paths.has(item.dataset.file));
  for (const item of items) item.style.display = paths.has(item.dataset.file) ? '' : 'none';
  group.querySelector('.count').textContent = String(visible.length);
  group.style.display = visible.length > 0 ? '' : 'none';
  return visible.length;
}

function applyFilters() {
  const isFiltering = searchInput.value.trim() !== '' || layerFilter.value !== '' || onlyViolations.checked;
  const paths = new Set(nodes.filter(matchesFilter).map((file) => file.path));
  if (isFiltering) focusNodes(paths);
  else clearHighlight();
  const visible = [...document.querySelectorAll('.rule-group')].reduce((total, group) => total + filterGroup(group, paths), 0);
  byId('panel-title').textContent = labels.panel + (isFiltering ? visible : result.violations.length) + ')';
}

searchInput.addEventListener('input', applyFilters);
layerFilter.addEventListener('change', applyFilters);
onlyViolations.addEventListener('change', applyFilters);

// Elegir un punto lleva a su primer hallazgo en el panel.
node.style('cursor', 'pointer').on('click', (event, file) => {
  event.stopPropagation();
  deselect();
  highlightNode(file.path);
  const items = [...document.querySelectorAll('.violation-item')].filter((item) => item.dataset.file === file.path);
  for (const item of items) item.classList.add('active');
  items[0]?.scrollIntoView({ block: 'nearest' });
});
svg.on('click', () => {
  deselect();
  applyFilters();
});
applyFilters();
`;
