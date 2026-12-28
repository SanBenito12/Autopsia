import * as fs from 'node:fs';
import * as path from 'node:path';
import { answerDialog, copied, expect, test } from './app';
import { branched, commit, empty, faulty, healthy, misconfigured, write } from './projects';

test('un proyecto sano solo dice «Listo» después de comprobarlo todo', async ({ folder, open }) => {
  const { page } = await open({ project: healthy(folder) });
  await expect(page.locator('.verdict')).toHaveText('Sin comprobar');
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await expect(page.locator('.reason')).toContainText('Todo pasó en el commit');
  await expect(page.getByRole('img', { name: 'Listo para producción' })).toBeVisible();
});

test('si el código cambia, deja de decir «Listo»', async ({ folder, open }) => {
  const root = healthy(folder);
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  write(root, { 'src/total.ts': 'export const total = (prices: number[]): number => prices.length;\n' });
  await page.getByRole('button', { name: 'Volver a analizar' }).click();
  await expect(page.locator('.verdict')).toHaveText('Sin comprobar');
});

test('si los tests fallan, enseña cuál y no dice «Listo»', async ({ folder, open }) => {
  const root = healthy(folder);
  write(root, { 'src/total.ts': 'export const total = (prices: number[]): number => prices.length;\n' });
  commit(root, 'Rompe la suma');
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('No está listo', { timeout: 60_000 });
  await page.getByText('Falla: tests').click();
  await expect(page.locator('.output')).toContainText('suma los precios');
});

test('del Resumen al problema, y del problema a cómo se arregla', async ({ folder, open }) => {
  const opened = await open({ project: faulty(folder) });
  const { page } = opened;
  await expect(page.locator('.verdict')).toHaveText('No está listo');
  await expect(page.locator('.todos .todo').first()).toContainText('Imports que se saltan tus capas');
  await page.getByRole('button', { name: 'Ver qué lo impide' }).click();
  await expect(page.getByRole('tab', { name: /Hallazgos/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.detail .where')).toContainText('src/domain/price.ts');
  await expect(page.locator('.snippet-line.active')).toContainText("from '../data/rows'");
  await page.getByRole('button', { name: 'Copiar para tu IA' }).click();
  await expect.poll(() => copied(opened)).toContain('src/domain/price.ts');
});

test('buscar, filtrar y quitar los filtros', async ({ folder, open }) => {
  const { page } = await open({ project: faulty(folder) });
  await page.getByRole('tab', { name: /Hallazgos/ }).click();
  const search = page.getByRole('textbox', { name: 'Buscar archivo o problema' });
  await search.fill('no existe esto');
  await expect(page.getByText('Nada coincide con tu búsqueda.')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar filtros' }).click();
  await expect(search).toHaveValue('');
  await expect(page.locator('.findings-section.blocks')).toBeVisible();
  await search.fill('last');
  await expect(page.locator('.findings-section.blocks')).toHaveCount(0);
  await expect(page.locator('.findings-section.later')).toBeVisible();
});

test('una excepción pide su motivo antes de copiarse', async ({ folder, open }) => {
  const opened = await open({ project: faulty(folder) });
  const { page } = opened;
  await page.getByRole('button', { name: 'Ver qué lo impide' }).click();
  await page.getByText('No es un problema').click();
  const copy = page.getByRole('button', { name: 'Copiar comentario' });
  await expect(copy).toBeDisabled();
  await page.getByRole('textbox', { name: 'Motivo' }).fill('se mueve en la próxima versión');
  await copy.click();
  await expect.poll(() => copied(opened)).toContain('se mueve en la próxima versión');
});

test('Publicar compara las ramas, da los pasos en orden y no toca el proyecto', async ({ folder, open }) => {
  const root = branched(folder);
  const before = fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8');
  const { page } = await open({ project: root });
  await page.getByRole('tab', { name: 'Publicar' }).click();
  await expect(page.locator('.publish .headline')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.publish')).toContainText('Arregla los precios negativos');
  expect(await page.locator('.steps > li').count()).toBeGreaterThan(1);
  expect(fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8')).toBe(before);
  expect(fs.readdirSync(root).filter((name) => name.startsWith('autopsia'))).toEqual([]);
});

test('el mapa enseña un archivo, quién lo importa y sus problemas', async ({ folder, open }) => {
  const { page } = await open({ project: faulty(folder) });
  await page.getByRole('tab', { name: 'Mapa' }).click();
  await page.getByRole('textbox', { name: 'Buscar archivo', exact: true }).fill('rows');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Lo importan (1)')).toBeVisible();
});

test('guarda el informe web y lo que se ve es lo mismo que en la app', async ({ folder, open }) => {
  const opened = await open({ project: faulty(folder) });
  const { page } = opened;
  await expect(page.locator('.verdict')).toHaveText('No está listo');
  const file = path.join(folder, 'informe.html');
  await answerDialog(opened, { save: file });
  await page.getByRole('button', { name: 'Más opciones' }).click();
  await page.getByRole('menuitem', { name: 'Guardar reporte web…' }).click();
  await expect(page.getByText('Guardado en informe.html')).toBeVisible();
  expect(fs.readFileSync(file, 'utf8')).toContain('<p class="verdict not-ready">No está listo</p>');
});

test('aceptar los problemas de hoy los aparta y los sigue enseñando', async ({ folder, open }) => {
  const root = faulty(folder);
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: 'Aceptar los problemas actuales' }).click();
  await page.getByRole('button', { name: 'Aceptar', exact: true }).click();
  await expect(page.locator('.verdict')).toHaveText('Sin comprobar');
  expect(fs.existsSync(path.join(root, 'autopsia-baseline.json'))).toBe(true);
  await page.getByRole('tab', { name: 'Hallazgos' }).click();
  await expect(page.locator('.findings-section.accepted')).toBeVisible();
});

test('una carpeta sin código y una configuración rota dicen qué hacer', async ({ folder, open }) => {
  const opened = await open({ project: empty(folder) });
  const { page } = opened;
  await expect(page.getByRole('heading', { name: 'Aquí no hay código' })).toBeVisible();
  await answerDialog(opened, { open: misconfigured(folder) });
  await page.getByRole('button', { name: 'Abrir otra carpeta' }).click();
  await expect(page.getByRole('alert')).toContainText('No se pudo analizar');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
});

test('cambia todo de idioma, también los hallazgos', async ({ folder, open }) => {
  const { page } = await open({ project: faulty(folder) });
  await expect(page.locator('.verdict')).toHaveText('No está listo');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('.verdict')).toHaveText('Not ready');
  await expect(page.locator('.todos .todo').first()).toContainText('Imports that skip your layers');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
});

test('el recorrido sale una sola vez y se cierra con Escape', async ({ folder, open }) => {
  const { page } = await open({ project: faulty(folder), withTour: true });
  await expect(page.locator('.driver-popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.driver-popover')).toHaveCount(0);
  await page.getByRole('button', { name: 'Volver a analizar' }).click();
  await page.waitForTimeout(1500);
  await expect(page.locator('.driver-popover')).toHaveCount(0);
});

test('la lista de proyectos recuerda cómo quedó cada uno', async ({ folder, open }) => {
  const { page } = await open({ project: faulty(folder) });
  await expect(page.locator('.verdict')).toHaveText('No está listo');
  await page.locator('.wordmark').click();
  await expect(page.getByRole('heading', { name: '¿Tu proyecto está listo para producción?' })).toBeVisible();
  await expect(page.locator('.recent .mark.bad')).toBeVisible();
  await page.locator('.recent-open').click();
  await expect(page.locator('.verdict')).toHaveText('No está listo');
});

test('el menú de la ventana habla el idioma elegido', async ({ folder, open }) => {
  const { app, page } = await open({ project: healthy(folder) });
  const menu = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map(({ label }) => label).slice(-5));
  await expect.poll(menu).toEqual(['Archivo', 'Edición', 'Ver', 'Ventana', 'Ayuda']);
  await page.getByRole('button', { name: 'English' }).click();
  await expect.poll(menu).toEqual(['File', 'Edit', 'View', 'Window', 'Help']);
});
