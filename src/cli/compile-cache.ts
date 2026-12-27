import * as nodeModule from 'node:module';

// Desde Node 22, guarda ya compilado el motor de TypeScript: el arranque baja a la mitad.
const { enableCompileCache } = nodeModule as { enableCompileCache?: () => unknown };
enableCompileCache?.();
