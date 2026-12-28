/**
 * Junta la CLI, su motor y d3 en un ejecutable que no necesita Node.js.
 *   npm run build:binary -- [archivo]
 * Necesita Bun instalado, solo para crearlo: https://bun.sh
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[2] ?? path.join(root, 'release', 'autopsia'));
const entry = path.join(root, 'dist', 'standalone.mjs');

fs.writeFileSync(entry, `import script from './vendor/d3.min.js' with { type: 'text' };
import license from './vendor/D3-LICENSE' with { type: 'text' };
import { embedD3 } from './infrastructure/d3-assets.js';
embedD3({ script, license });
await import('./index.js');
`);
fs.mkdirSync(path.dirname(output), { recursive: true });
const { status, error } = spawnSync(process.env.BUN ?? 'bun', ['build', '--compile', '--minify', '--outfile', output, entry], { stdio: 'inherit' });
fs.rmSync(entry);
if (error) console.error('Falta Bun: https://bun.sh');
process.exit(status ?? 1);
