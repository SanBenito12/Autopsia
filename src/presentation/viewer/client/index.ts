import { GRAPH_SCRIPT } from './graph';
import { HEADER_SCRIPT } from './header';
import { MODEL_SCRIPT } from './model';
import { PANEL_SCRIPT } from './panel';

/**
 * Script del reporte. Es JavaScript de navegador guardado como texto porque el
 * HTML debe ser un único archivo sin conexión; tests/self-audit.test.ts lo pasa
 * por las mismas comprobaciones que el resto del código.
 */
export const CLIENT_SCRIPT = [MODEL_SCRIPT, HEADER_SCRIPT, GRAPH_SCRIPT, PANEL_SCRIPT].join('');
