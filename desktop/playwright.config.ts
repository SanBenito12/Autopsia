import { defineConfig } from '@playwright/test';

/** Pruebas de la app ya compilada, con proyectos inventados y sin ventana a la vista. */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'out/e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 2,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { trace: 'off' },
});
