/** Cabecera: resumen, fases, salud por capa y leyenda. */
export const HEADER_SCRIPT = `
function renderMeta() {
  byId('meta').textContent = result.root + ' · ' + result.totalFiles + labels.filesCoverage + coveragePercent + '% · ' +
    new Date(result.scannedAt).toLocaleString(language);
}

const PHASE_COLORS = { pass: 'var(--good)', warn: 'var(--warning)', fail: 'var(--critical)' };

function renderReadiness({ cleanArchVerdict, phases }) {
  const bar = byId('readiness');
  bar.append(el('span', 'r-pill verdict ' + cleanArchVerdict, labels.verdicts[cleanArchVerdict]));
  for (const { id, status, issuesCount } of phases) {
    const dot = el('i');
    dot.style.background = PHASE_COLORS[status];
    bar.append(el('span', 'r-pill', dot, labels.phases[id] + (issuesCount ? ' (' + issuesCount + ')' : '')));
  }
}

function healthColor(percent) {
  if (percent >= 90) return 'var(--good)';
  return percent >= 70 ? 'var(--warning)' : 'var(--critical)';
}

function renderHealth([layer, percent]) {
  const files = result.filesByLayer[layer] ?? 0;
  const unknown = files === 0 || result.analysis?.complete === false;
  const text = unknown ? '—' : percent + '%';
  const fill = el('span');
  fill.style.width = unknown ? '0%' : text;
  fill.style.background = unknown ? 'var(--muted)' : healthColor(percent);
  const label = el('div', 'label', el('span', '', layer + ' (' + files + ')'), el('span', 'pct', text));
  byId('health').append(el('div', 'item', label, el('div', 'bar', fill)));
}

function legendRow(swatchClass, color, text) {
  const swatch = el('span', swatchClass);
  if (color) swatch.style.background = color;
  byId('legend').append(el('div', 'row', swatch, el('span', '', text)));
}

renderMeta();
if (result.readiness) renderReadiness(result.readiness);
Object.entries(result.healthByLayer).forEach(renderHealth);
for (const layer of layers) legendRow('dot', layerColor.get(layer), layer);
if (hasUnlayered) legendRow('dot', UNLAYERED, labels.unlayered);
legendRow('line', '', labels.badImport);
`;
