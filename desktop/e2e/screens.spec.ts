import axe from 'axe-core';
import type { Page } from '@playwright/test';
import { expect, resize, test, type Opened } from './app';
import { branched, doubtful, faulty } from './projects';

/** Las reglas que se pueden comprobar solas de WCAG 2.2, nivel AA: contraste, nombres, orden y teclado. */
const RULES = { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] };

async function problemsIn(page: Page): Promise<string[]> {
  await page.evaluate(axe.source);
  const { violations } = await page.evaluate((options) => (window as unknown as { axe: typeof axe }).axe.run(document, options), RULES);
  return violations.flatMap(({ id, nodes }) => nodes.map(({ target, failureSummary }) => `${id}: ${target.join(' ')} — ${failureSummary}`));
}

/** Nada debe salirse por un lado ni quedar cortado sin aviso. */
const overflowing = (page: Page): Promise<string[]> => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('.view, .page, .titlebar, .project, .tabs, .sidebar, .list-pane, .detail, .branch-panel, .branch-list')]
    .filter((element) => element.scrollWidth > element.clientWidth + 1)
    .map((element) => `${element.className}: ${element.scrollWidth} > ${element.clientWidth}`));

const SCREENS: [string, (page: Page) => Promise<void>][] = [
  ['Resumen', async (page) => { await page.locator('[data-tour=tab-summary]').click(); await expect(page.locator('.verdict')).toBeVisible(); }],
  ['Latido abierto', async (page) => { await page.locator('.beat button').nth(1).click(); await expect(page.locator('.check-panel')).toBeVisible(); }],
  ['Ramas', async (page) => {
    if (await page.locator('.branch-button').count() === 0) return;
    await page.locator('.branch-button').click();
    await page.locator('.branch-row').last().click();
    await expect(page.locator('.branch-panel')).toBeVisible();
  }],
  ['Hallazgos', async (page) => { await page.locator('[data-tour=tab-findings]').click(); await page.locator('.finding').first().click(); await expect(page.locator('.detail h2')).toBeVisible(); }],
  ['Publicar', async (page) => { await page.locator('[data-tour=tab-publish]').click(); await expect(page.locator('.publish .headline, .publish .state h2')).toBeVisible({ timeout: 60_000 }); }],
  ['Mapa', async (page) => { await page.locator('[data-tour=tab-map]').click(); await expect(page.locator('.graph-view > svg')).toBeVisible(); }],
  ['Ajustes', async (page) => { await page.locator('[data-tour=settings][aria-pressed=false]').click(); await expect(page.locator('.settings')).toBeVisible(); }],
];

const visit = async (opened: Opened, check: (screen: string) => Promise<void>): Promise<void> => {
  for (const [screen, go] of SCREENS) {
    await go(opened.page);
    await check(screen);
    await opened.page.keyboard.press('Escape');
  }
};

for (const colorScheme of ['dark', 'light'] as const) {
  test(`cada pantalla se lee y se usa sin barreras (${colorScheme})`, async ({ folder, open }) => {
    const opened = await open({ project: branched(folder) });
    await opened.page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await visit(opened, async (screen) => { expect.soft(await problemsIn(opened.page), screen).toEqual([]); });
  });
}

for (const [colorScheme, zoom] of [['dark', 1], ['light', 2]] as const) {
  test(`un aviso por revisar se lee y cabe (${colorScheme}, zoom ${zoom * 100} %)`, async ({ folder, open }) => {
    const opened = await open({ project: doubtful(folder) });
    const { page } = opened;
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await resize(opened, 960, 620);
    await opened.app.evaluate(({ BrowserWindow }, factor) => { BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(factor); }, zoom);
    for (const [screen, go] of [SCREENS[0], SCREENS[3]]) {
      await go(page);
      expect.soft(await problemsIn(page), screen).toEqual([]);
      expect.soft(await overflowing(page), screen).toEqual([]);
    }
    await expect(page.locator('.accept button')).toBeVisible();
  });
}

for (const [width, height, zoom, lang] of [[960, 620, 1, 'es'], [960, 620, 1, 'en'], [1440, 900, 1, 'es'], [960, 620, 2, 'es']] as const) {
  test(`nada se sale a ${width} × ${height}, zoom ${zoom * 100} %, ${lang}`, async ({ folder, open }) => {
    const opened = await open({ project: branched(folder), lang });
    await expect(opened.page.locator('.verdict')).toBeVisible();
    await resize(opened, width, height);
    await opened.app.evaluate(({ BrowserWindow }, factor) => { BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(factor); }, zoom);
    await visit(opened, async (screen) => { expect.soft(await overflowing(opened.page), screen).toEqual([]); });
  });
}

test('se llega a todo solo con el teclado', async ({ folder, open }) => {
  const { page } = await open({ project: faulty(folder) });
  await expect(page.locator('.verdict')).toBeVisible();
  await page.locator('[role=tab][aria-selected=true]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /Hallazgos/ })).toBeFocused();
  for (let presses = 0; presses < 12 && await page.locator('.finding:focus').count() === 0; presses += 1) await page.keyboard.press('Tab');
  await expect(page.locator('.finding:focus')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('.detail h2')).toBeVisible();
  const outline = await page.locator('.finding:focus').evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).not.toBe('none');
});
