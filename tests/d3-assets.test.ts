import { afterEach, describe, expect, it, vi } from 'vitest';

describe('d3 dentro del ejecutable', () => {
  afterEach(() => { vi.resetModules(); });

  it('usa el que lleva dentro, sin buscar archivos al lado', async () => {
    const { embedD3, loadD3 } = await import('../src/infrastructure/d3-assets');
    embedD3({ script: 'd3 incluido', license: 'ISC' });
    expect(loadD3('/no/existe')).toEqual({ script: 'd3 incluido', license: 'ISC' });
  });

  it('sin nada dentro, lo toma del paquete instalado', async () => {
    const { loadD3 } = await import('../src/infrastructure/d3-assets');
    expect(loadD3('/no/existe').script).toContain('d3');
  });
});
