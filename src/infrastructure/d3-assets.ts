import * as fs from 'fs';
import * as path from 'path';

export interface D3Assets {
  script: string;
  license: string;
}

/** El paquete publicado lleva d3 en dist/vendor; en desarrollo y en la app de escritorio sale de node_modules. */
export function loadD3(vendor = path.join(__dirname, '..', 'vendor')): D3Assets {
  const read = (file: string) => fs.readFileSync(file, 'utf-8');
  const bundled = path.join(vendor, 'd3.min.js');
  if (fs.existsSync(bundled)) return { script: read(bundled), license: read(path.join(vendor, 'D3-LICENSE')) };
  const installed = path.resolve(path.dirname(require.resolve('d3')), '..');
  return { script: read(path.join(installed, 'dist', 'd3.min.js')), license: read(path.join(installed, 'LICENSE')) };
}
