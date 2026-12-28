import * as path from 'path';
import { ScanResult } from '../../domain/types';
import { getLocale, present, t } from '../../shared/i18n';
import { CLIENT_SCRIPT } from './client';
import { violationEdges } from './edges';
import { FONT_FACES } from './fonts';
import { LOGO } from './logo';
import { openingOf, sectionsOf } from './sections';
import { STYLES } from './styles';

export { violationEdges };

/** Librería que se incrusta en el reporte para que funcione sin conexión. */
export interface EmbeddedLibrary {
  script: string;
  license: string;
}

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Textos que pinta el script del navegador. */
const clientLabels = () => ({
  unlayered: t('viewer.unlayered'),
  badImport: t('viewer.badImport'),
  oneProblem: t('viewer.oneProblem'),
  problems: t('viewer.problems'),
  nothing: t('viewer.nothing'),
  noMatches: t('viewer.noMatches'),
  strengths: t('section.strengths'),
  layers: t('github.layers'),
  files: t('github.files'),
  clean: t('github.clean'),
});

/** Datos del reporte en el idioma actual, listos para ir dentro de un <script>. */
function payloadOf(result: ScanResult): string {
  const { violations, tolerated, analysis, strengths = [] } = result;
  const payload = {
    result: {
      ...result,
      violations: violations.map((v) => present(v)),
      tolerated: tolerated?.map((v) => present(v)),
      analysis: analysis && { ...analysis, issues: analysis.issues.map((issue) => present(issue)) },
    },
    sections: sectionsOf(result),
    strengths: strengths.map(({ code, params }) => t(code, params)),
    violationEdges: violationEdges(result),
    labels: clientLabels(),
  };
  // Evita cerrar el <script> si alguna ruta contiene "</script>"
  return JSON.stringify(payload).replace(/</g, '\\u003c');
}

/** El veredicto va escrito en el HTML: se lee aunque el script no llegue a correr. */
function opening(result: ScanResult): string {
  const { state, verdict, reason, about } = openingOf(result);
  const when = new Date(result.scannedAt);
  const lines = [...about, Number.isNaN(when.getTime()) ? '' : when.toLocaleString(getLocale(), { dateStyle: 'long', timeStyle: 'short' })].filter(Boolean);
  return `<header>
  <p class="brand">${LOGO}Autopsia</p>
  <h1 class="project">${escapeHtml(path.basename(result.root))}</h1>
  <p class="verdict ${state}">${escapeHtml(verdict)}</p>
  <p class="reason">${escapeHtml(reason)}</p>
  <p class="about">${lines.map((line) => `<span>${escapeHtml(line)}</span>`).join('')}</p>
</header>`;
}

function markup(result: ScanResult): string {
  const text = (key: Parameters<typeof t>[0]) => escapeHtml(t(key));
  return `${opening(result)}
<main>
  <section class="findings">
    <div class="filters">
      <input type="search" id="search-input" aria-label="${text('viewer.searchPlaceholder')}" placeholder="${text('viewer.searchPlaceholder')}" autocomplete="off">
      <select id="layer-filter" aria-label="${text('viewer.allLayers')}">
        <option value="">${text('viewer.allLayers')}</option>
      </select>
    </div>
    <div id="sections"></div>
    <p id="no-matches" role="status"></p>
  </section>
  <section id="graph" aria-label="${text('viewer.map')}">
    <div class="graph-controls">
      <label><input type="checkbox" id="only-violations"> ${text('viewer.onlyProblems')}</label>
      <button type="button" id="reset-zoom">${text('viewer.resetZoom')}</button>
    </div>
    <div class="legend" id="legend"></div>
  </section>
</main>
<div id="tooltip"></div>`;
}

/**
 * Informe web: un archivo autocontenido con el veredicto, los hallazgos en el
 * orden de la app y el mapa de archivos.
 */
export function renderHtml(result: ScanResult, d3: EmbeddedLibrary): string {
  return `<!DOCTYPE html>
<html lang="${getLocale()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Autopsia — ${escapeHtml(path.basename(result.root))}</title>
<style>
${FONT_FACES}
${STYLES}
</style>
</head>
<body>
${markup(result)}
<script id="autopsia-data" type="application/json">${payloadOf(result)}</script>
<script>/*
${d3.license}
*/
${d3.script.replace(/<\/script/gi, '<\\/script')}</script>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>
`;
}
