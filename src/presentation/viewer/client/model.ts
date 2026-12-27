/** Datos del reporte y utilidades del DOM que comparte el resto del script. */
export const MODEL_SCRIPT = `
const byId = (id) => document.getElementById(id);

// Un archivo cortado a medias debe decirlo, no quedarse en blanco.
function readReport() {
  try {
    return JSON.parse(byId('autopsia-data').textContent);
  } catch (error) {
    document.body.textContent = 'Autopsia: ' + error.message;
    throw error;
  }
}
const { result, sections, strengths, violationEdges, labels } = readReport();

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

// La misma paleta que la app; el rojo queda reservado para los problemas.
const PALETTE = [1, 2, 3, 4, 5, 6, 7, 8].map((position) => 'var(--layer-' + position + ')');
const UNLAYERED = 'var(--layer-none)';
const layers = Object.keys(result.filesByLayer);
const layerColor = new Map(layers.map((layer, i) => [layer, PALETTE[i % PALETTE.length]]));
const colorOf = (node) => node.layer ? layerColor.get(node.layer) : UNLAYERED;

const nodes = result.graph.map((node) => ({ ...node }));
const hasUnlayered = nodes.some((node) => !node.layer);

function buildLinks() {
  const paths = new Set(nodes.map((node) => node.path));
  const broken = new Set(violationEdges);
  return result.graph.flatMap((node) => node.internalImports
    .filter((target) => paths.has(target))
    .map((target) => ({ source: node.path, target, violation: broken.has(node.path + '|' + target) })));
}
const links = buildLinks();

function countBy(keys) {
  const counts = new Map();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}
const violationsByFile = countBy(result.violations.map((violation) => violation.file));
const degree = countBy(links.flatMap((link) => [link.source, link.target]));
const radiusOf = (node) => 5 + Math.min(6, Math.sqrt(degree.get(node.path) ?? 0) * 2);
const dirtyStroke = (node) => violationsByFile.has(node.path) ? 'var(--violation)' : 'var(--page)';
const dirtyWidth = (node) => violationsByFile.has(node.path) ? 2 : 1.5;
`;
