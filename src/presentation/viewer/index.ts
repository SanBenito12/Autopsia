import { analysisCoveragePercent } from '../../domain/coverage';
import * as path from 'path';
import { ScanResult } from '../../domain/types';
import { getLocale, present, t } from '../../shared/i18n';
import { CLIENT_SCRIPT } from './client';
import { violationEdges } from './edges';
import { FONT_FACES } from './fonts';
import { LOGO } from './logo';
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
  filesCoverage: t('viewer.filesCoverage'),
  unlayered: t('viewer.unlayered'),
  badImport: t('viewer.badImport'),
  oneViolation: t('viewer.oneViolation'),
  violations: t('viewer.violations'),
  panel: t('viewer.panel'),
  clean: t('viewer.clean'),
  incomplete: t('viewer.incomplete'),
  verdicts: {
    verified: t('report.verdict.verified'),
    partial: t('report.verdict.partial'),
    failing: t('report.verdict.failing'),
    unverified: t('report.verdict.unverified'),
  },
  phases: {
    foundation: t('report.phase.foundation'),
    architecture: t('report.phase.architecture'),
    flows: t('report.phase.flows'),
    production: t('report.phase.production'),
  },
});

/** Datos del reporte en el idioma actual, listos para ir dentro de un <script>. */
function payloadOf(result: ScanResult): string {
  const { violations, tolerated, analysis } = result;
  const payload = {
    result: {
      ...result,
      violations: violations.map((v) => present(v)),
      tolerated: tolerated?.map((v) => present(v)),
      analysis: analysis && { ...analysis, issues: analysis.issues.map((issue) => present(issue)) },
    },
    coveragePercent: analysisCoveragePercent(result),
    violationEdges: violationEdges(result),
    labels: clientLabels(),
    language: getLocale(),
  };
  // Evita cerrar el <script> si alguna ruta contiene "</script>"
  return JSON.stringify(payload).replace(/</g, '\\u003c');
}

function markup(): string {
  const text = (key: Parameters<typeof t>[0]) => escapeHtml(t(key));
  return `<header>
  <div class="title">
    <h1>${LOGO}Autopsia</h1>
    <div class="meta" id="meta"></div>
  </div>
  <div class="health" id="health"></div>
  <div class="readiness-bar" id="readiness"></div>
</header>
<main>
  <div id="graph">
    <div class="legend" id="legend"></div>
    <div class="graph-controls">
      <button type="button" class="btn-control" id="reset-zoom">${text('viewer.resetZoom')}</button>
    </div>
  </div>
  <aside>
    <h2 id="panel-title"></h2>
    <div class="filters">
      <input type="search" id="search-input" aria-label="${text('viewer.searchPlaceholder')}" placeholder="${text('viewer.searchPlaceholder')}" autocomplete="off">
      <select id="layer-filter" aria-label="${text('viewer.allLayers')}">
        <option value="">${text('viewer.allLayers')}</option>
      </select>
      <label class="toggle-row">
        <input type="checkbox" id="only-violations">
        <span>${text('viewer.onlyViolations')}</span>
      </label>
    </div>
    <div id="violations"></div>
  </aside>
</main>
<div id="tooltip"></div>`;
}

/**
 * Visor HTML interactivo del grafo de dependencias: un archivo autocontenido
 * con el grafo coloreado por capa, las aristas que violan reglas en rojo,
 * tooltip por archivo, panel de violaciones y salud por capa.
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
${markup()}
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
