import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, openExport, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const panel = page => page.locator('#images-panel');
const search = page => panel(page).getByRole('searchbox', { name: 'Rechercher une image ou un émoji', exact: true });
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function open(page) {
  await registerByApi(page, 'Émilie Images');
  const id = await createBoardByApi(page, 'Images et émojis');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  return { id, objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects };
}

test('tous les émojis se cherchent en français ou en anglais, prennent une teinte et reviennent en tête', async ({ page }) => {
  const outside = [];
  page.on('request', request => { if (/^https?:/u.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1') outside.push(request.url()); });
  const { objects } = await open(page);
  await button(page, 'Images').click();
  // La recherche reçoit la frappe sans clic.
  await expect(search(page)).toBeFocused();
  await expect(button(panel(page), 'Pouce vers le haut')).toBeVisible();
  await page.keyboard.type('coeur');
  await expect(button(panel(page), 'Cœur rouge')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: /^Importer une image/u })).toHaveCount(0);
  await search(page).fill('rocket');
  await expect(button(panel(page), 'Fusée')).toBeVisible();
  await search(page).fill('');

  await button(panel(page), 'Émojis').click();
  const families = panel(page).locator('summary');
  await expect(families).toHaveCount(9);
  await families.filter({ hasText: 'Personnes et corps' }).click();
  await expect(button(panel(page), 'Signe de la main').locator('img')).toHaveAttribute('data-emoji', '👋');
  await button(panel(page), 'Peau mate').click();
  await expect(button(panel(page), 'Signe de la main').locator('img')).toHaveAttribute('data-emoji', '👋🏾');
  expect((await new AxeBuilder({ page }).include('#images-panel').analyze()).violations).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('emojis.png') });
  await button(panel(page), 'Signe de la main').click();
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(objects).toMatchObject([{ type: 'image', imageAlt: 'Signe de la main', w: 72, h: 72 }]);

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Images').click();
  await expect(panel(page).getByRole('group', { name: 'Émojis', exact: true }).getByRole('button').first().locator('img')).toHaveAttribute('data-emoji', '👋🏾');
  expect(outside).toEqual([]);
});

test('« Tout » montre un extrait de chaque famille et mène à son onglet', async ({ page }) => {
  await registerByApi(page, 'Émilie Plans');
  const plan = { id: 'plan', type: 'image', x: 0, y: 300, w: 160, h: 120, url: pixel, imageAlt: 'Plan des salles' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Plans', objects: [plan] } });
  expect(imported.status()).toBe(201);
  await openAtStartView(page, (await imported.json()).board.id);
  await button(page, 'Images').click();
  await expect(button(panel(page), 'Plan des salles')).toBeVisible();
  await search(page).fill('plan');
  await expect(button(panel(page), 'Plan des salles')).toBeVisible();
  await button(panel(page), 'Images').click();
  await search(page).fill('introuvable');
  await expect(panel(page).getByRole('status')).toHaveText('Aucune image trouvée sur ce tableau.');
  await search(page).fill('');
  await button(panel(page), 'Tout').click();
  await button(panel(page), 'Voir toutes les images').click();
  await expect(button(panel(page), 'Images')).toHaveAttribute('aria-pressed', 'true');
  await button(panel(page), 'Tout').click();
  await button(panel(page), 'Voir tous les émojis').click();
  await expect(button(panel(page), 'Émojis')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('un émoji se glisse à sa place, et chaque volet à recherche s’ouvre prêt à la frappe', async ({ page }) => {
  const { objects } = await open(page);
  await button(page, 'Images').click();
  const source = await button(panel(page), 'Fusée').boundingBox();
  const area = await page.getByTestId('board-canvas').boundingBox();
  const drop = { x: Math.round(area.x + area.width / 2 + 150), y: Math.round(area.y + area.height / 2 - 60) };
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 5 });
  await expect(page.getByTestId('placement-preview').locator('img')).toHaveAttribute('data-emoji', '🚀');
  await page.mouse.up();
  await expect.poll(async () => (await objects()).map(({ x, y, w, h }) => [Math.round(x + w / 2), Math.round(y + h / 2)])).toEqual([[150, -60]]);
  for (const [tool, name] of [['Formes et connecteurs', 'Rechercher une forme'], ['Icônes', 'Rechercher un pictogramme']]) {
    await button(page, tool).click();
    await expect(page.getByRole('searchbox', { name, exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tool-panel')).toHaveCount(0);
  }
});

/** Sur la ligne du milieu d’un pouce levé agrandi : pixels de ses deux couleurs, et pixels d’un mélange des deux, donc flous. */
const middle = (page, side) => page.getByTestId('board-canvas').evaluate((canvas, side) => {
  const length = Math.round(side * canvas.width / canvas.clientWidth);
  const { data } = canvas.getContext('2d').getImageData(Math.round((canvas.width - length) / 2), Math.round(canvas.height / 2), length, 1);
  const near = (at, color) => color.every((value, channel) => Math.abs(data[at + channel] - value) < 6);
  let plain = 0, mixed = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (near(at, [255, 220, 93]) || near(at, [239, 150, 69])) plain++;
    else if (data[at] - data[at + 2] > 100) mixed++;
  }
  return { plain, mixed };
}, side);

test('un émoji agrandi reste net, dans le tableau et dans le SVG ; sans son dessin, l’image du tableau sert', async ({ page }) => {
  const { id, objects } = await open(page);
  await button(page, 'Images').click();
  await button(panel(page), 'Pouce vers le haut').click();
  await expect.poll(async () => (await objects()).length).toBe(1);
  const [{ url }] = await objects();
  expect(Buffer.from(url.split(',')[1], 'base64').toString('latin1')).toContain('tEXtEmoji\x001f44d');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Émoji géant',
    objects: [{ id: 'grand', type: 'image', x: -300, y: -300, w: 600, h: 600, url, imageAlt: 'Pouce', fill: '#00000000', strokeWidth: 0 }] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  // Une réponse gardée par le navigateur échapperait à une coupure du réseau : la page elle-même ne reçoit rien.
  await page.addInitScript(() => {
    const { fetch } = window;
    window.fetch = (url, options) => sessionStorage.getItem('sans-dessins') && String(url).includes('/api/emojis') ? Promise.reject(new TypeError()) : fetch(url, options);
  });
  await page.evaluate(() => sessionStorage.setItem('sans-dessins', '1'));
  await openAtStartView(page, board.id);
  await expect.poll(async () => (await middle(page, 600)).plain).toBeGreaterThan(300);
  expect((await middle(page, 600)).mixed, 'l’image de 144 px, étirée').toBeGreaterThan(12);
  await openAtStartView(page, id);
  await button(page, 'Images').click();
  await expect(button(panel(page), 'Fusée')).toHaveText('🚀');
  await button(panel(page), 'Fusée').click();
  await expect.poll(async () => (await objects()).length).toBe(2);
  await page.evaluate(() => sessionStorage.removeItem('sans-dessins'));
  await openAtStartView(page, board.id);
  await expect.poll(async () => (await middle(page, 600)).plain).toBeGreaterThan(300);
  await expect.poll(async () => (await middle(page, 600)).mixed, 'des bords nets').toBeLessThan(9);
  await page.screenshot({ path: test.info().outputPath('grand.png') });
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter en SVG');
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
  expect(await readFile(await download.path(), 'utf8')).toContain('data:image/svg+xml,');
});

test('un émoji choisi avant l’arrivée de son dessin l’attend au lieu de se poser flou', async ({ page }) => {
  const { objects } = await open(page);
  await page.route('**/api/emojis?*', async route => {
    await new Promise(resolve => { setTimeout(resolve, 700); });
    await route.continue();
  });
  await button(page, 'Images').click();
  await button(panel(page), 'Fusée').click();
  await expect.poll(async () => (await objects()).length).toBe(1);
  const [{ url }] = await objects();
  expect(Buffer.from(url.split(',')[1], 'base64').toString('latin1')).toContain('tEXtEmoji\x001f680');
  await expect(panel(page)).toHaveCount(0);
});
