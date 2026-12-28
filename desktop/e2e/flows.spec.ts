import * as fs from 'node:fs';
import * as path from 'node:path';
import { answerDialog, copied, expect, test } from './app';
import { branched, commit, empty, doubtful, faulty, git, healthy, misconfigured, write } from './projects';

test('un proyecto sano solo dice «Listo» después de comprobarlo todo', async ({ folder, open }) => {
  const { page } = await open({ project: healthy(folder) });
  await expect(page.locator('.verdict')).toHaveText('Sin comprobar');
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await expect(page.locator('.reason')).toContainText('Todo pasó en el commit');
  await expect(page.getByRole('img', { name: 'Listo para producción' })).toBeVisible();
});

test('si el código cambia, deja de decir «Listo» y lo comprueba otra vez sin que nadie lo pida', async ({ folder, open }) => {
  const root = healthy(folder);
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  write(root, { 'src/total.ts': 'export const total = (prices: number[]): number => prices.length;\n' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.verdict')).toHaveText('No está listo', { timeout: 60_000 });
  await expect(page.locator('.reason')).toContainText('tests');
});

test('lo que se comprobó sigue valiendo al volver a abrir la app', async ({ folder, open }) => {
  const project = healthy(folder);
  const { app, page } = await open({ project });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await app.close();
  const { page: again } = await open({ project });
  await expect(again.locator('.verdict')).toHaveText('Listo para producción');
  await expect(again.getByRole('button', { name: 'Cancelar' })).toHaveCount(0);
});

test('comprueba sola los proyectos que ya se pidieron, y se puede apagar', async ({ folder, open }) => {
  const project = healthy(folder);
  const { app, page } = await open({ project });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await app.close();
  write(project, { 'src/total.ts': 'export const total = (prices: number[]): number => prices.reduce((sum, price) => sum + price);\n' });
  const { page: again } = await open({ project });
  await expect(again.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await again.getByRole('button', { name: 'Más opciones' }).click();
  await again.getByRole('menuitemcheckbox', { name: 'Comprobar todo al abrir', checked: true }).click();
  write(project, { 'src/total.ts': 'export const total = (prices: number[]): number => prices.reduce((sum, price) => price + sum, 0);\n' });
  await again.getByRole('button', { name: 'Volver a analizar' }).click();
  await expect(again.locator('.verdict')).toHaveText('Sin comprobar');
});

test('cada latido dice qué pasó y se puede repetir solo', async ({ folder, open }) => {
  const root = healthy(folder);
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Tests falta' }).click();
  await expect(page.locator('.check-panel')).toContainText('Todavía no se ha corrido');
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await expect(page.locator('.check-panel')).toContainText('npm run test');
  await page.getByRole('button', { name: 'Comprobar solo tests' }).click();
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
});

test('si falta instalar algo, da el botón que lo arregla', async ({ folder, open }) => {
  const root = healthy(folder);
  write(root, {
    'package.json': { name: 'tienda', private: true, type: 'module', scripts: { typecheck: 'node -e ""', lint: 'node -e ""', test: 'node prueba.mjs', build: 'node -e ""', postinstall: 'node instalar.mjs' }, dependencies: { zod: 'file:./zod' } },
    'zod/package.json': { name: 'zod', version: '1.0.0', main: 'index.js' }, 'zod/index.js': 'module.exports = {};\n',
    'prueba.mjs': "import 'zod';\n", 'instalar.mjs': '',
  });
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await page.getByText('Falta: tests').click();
  await expect(page.locator('.check-panel')).toContainText('npm install');
  await page.getByRole('button', { name: 'Instalar las dependencias' }).click();
  await expect(page.locator('.check-panel')).toContainText('npm run test', { timeout: 60_000 });
  expect(fs.existsSync(path.join(root, 'node_modules', 'zod'))).toBe(true);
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

test('un posible fallo no deja decir «Listo» hasta que alguien lo mira, y aceptarlo no repite los tests', async ({ folder, open }) => {
  const root = doubtful(folder);
  const baseline = path.join(root, 'autopsia-baseline.json');
  const { page } = await open({ project: root });
  const verdict = page.locator('.verdict');
  const accept = page.getByRole('button', { name: 'Ya lo revisé, está bien' });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect(page.getByRole('button', { name: 'Comprobar otra vez' })).toBeVisible({ timeout: 60_000 });
  await expect(verdict).toHaveText('Falta revisar');
  await expect(page.locator('.reason')).toHaveText('2 posibles fallos necesitan que los mires tú.');

  await page.getByRole('button', { name: 'Revisar los avisos' }).click();
  await page.locator('.places .finding-place').nth(1).click();
  await accept.click();
  await expect(page.locator('.findings-section.accepted')).toBeVisible();
  await expect(page.locator('.detail .where')).toContainText('línea 6');
  await expect(accept).toBeEnabled();
  await accept.click();
  await page.getByRole('tab', { name: 'Resumen' }).click();
  await expect(verdict).toHaveText('Listo para producción', { timeout: 30_000 });
  expect(fs.readFileSync(path.join(folder, 'veces'), 'utf8')).toBe('x');

  await page.getByRole('tab', { name: 'Hallazgos' }).click();
  for (let left = 2; left > 0; left--) {
    const again = page.getByRole('button', { name: 'Volver a contarlo' });
    if (!await again.isVisible()) await page.locator('.findings-section.accepted h3 button').click();
    if (!await again.isVisible()) await page.locator('.findings-section.accepted .finding').first().click();
    await expect(again).toBeEnabled();
    await again.click();
    await expect(page.locator('.findings-section.review h3 .count')).toHaveText(String(3 - left));
  }
  await expect.poll(() => fs.existsSync(baseline)).toBe(false);
  await page.getByRole('tab', { name: 'Resumen' }).click();
  await expect(verdict).toHaveText('Falta revisar');
});

test('se puede aceptar un aviso mientras se comprueba, sin perder lo que ya corre', async ({ folder, open }) => {
  const { page } = await open({ project: doubtful(folder, { isSlow: true }) });
  await page.getByRole('button', { name: 'Comprobar todo' }).click();
  await expect.poll(() => fs.existsSync(path.join(folder, 'veces')), { timeout: 60_000 }).toBe(true);
  await page.getByRole('tab', { name: 'Hallazgos' }).click();
  for (const accepted of ['1', '2']) {
    await page.getByRole('button', { name: 'Ya lo revisé, está bien' }).click();
    await expect(page.locator('.findings-section.accepted h3 .count')).toHaveText(accepted);
  }
  await page.getByRole('tab', { name: 'Resumen' }).click();
  await expect(page.locator('.verdict')).toHaveText('Comprobando');
  fs.writeFileSync(path.join(folder, 'sigue'), '');
  await expect(page.locator('.verdict')).toHaveText('Listo para producción', { timeout: 60_000 });
  await expect(page.getByText('terminada: listo para producción')).toBeVisible();
  expect(fs.readFileSync(path.join(folder, 'veces'), 'utf8')).toBe('x');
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

const headOf = (root: string): string => fs.readFileSync(path.join(root, '.git', 'HEAD'), 'utf8').trim();

test('cambia de rama desde la app y analiza la nueva', async ({ folder, open }) => {
  const root = branched(folder);
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Rama development' }).click();
  await page.getByRole('button', { name: /^staging/ }).click();
  await page.getByRole('button', { name: 'Cambiarme a esta rama' }).click();
  await expect(page.getByRole('button', { name: 'Rama staging' })).toBeVisible();
  await expect(page.locator('.verdict')).toHaveText('Sin comprobar');
  expect(headOf(root)).toBe('ref: refs/heads/staging');
});

test('con cambios sin commit no deja cambiarse, pero sí revisar la otra rama', async ({ folder, open }) => {
  const root = branched(folder);
  git(root, 'switch', '-q', 'staging');
  write(root, { 'src/total.ts': 'export const total = 0; // a medias\n' });
  const { page } = await open({ project: root });
  await page.getByRole('button', { name: 'Rama staging' }).click();
  await expect(page.locator('.branch-standing')).toContainText('1 archivo sin commit');
  await page.getByRole('button', { name: /^development/ }).click();
  await expect(page.getByRole('button', { name: 'Cambiarme a esta rama' })).toBeDisabled();
  await page.getByRole('button', { name: 'Revisar sin cambiarme' }).click();
  await expect(page.getByText('Estás revisando development. Tu carpeta sigue en staging.')).toBeVisible();
  await page.getByRole('tab', { name: 'Hallazgos' }).click();
  await page.locator('.finding').first().click();
  // Ese archivo solo existe en la otra rama: se lee de Git
  await expect(page.locator('.snippet')).toContainText('unused');
  await expect(page.getByRole('button', { name: 'Abrir en el editor' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Volver a staging' }).click();
  await expect(page.getByText('Estás revisando')).toHaveCount(0);
  expect([headOf(root), fs.readFileSync(path.join(root, 'src/total.ts'), 'utf8')]).toEqual(['ref: refs/heads/staging', 'export const total = 0; // a medias\n']);
});

test('si te cambias de rama en la terminal, la app lo nota al volver', async ({ folder, open }) => {
  const root = branched(folder);
  const { page } = await open({ project: root });
  await expect(page.getByRole('button', { name: 'Rama development' })).toBeVisible();
  git(root, 'switch', '-q', 'staging');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: 'Rama staging' })).toBeVisible();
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
