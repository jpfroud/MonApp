import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, viewport, workshop } from './comment-support.mjs';
import { showHome } from './home-support.mjs';
import { plannedBoard } from './planned-board.mjs';
import { createBoardByApi, openBoardSearch, registerByApi, searchChoice } from './support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });

const zoom = async page => Number.parseFloat((await page.getByRole('button', { name: /^Niveau de zoom/u }).textContent()).replace(',', '.'));
const note = (text, x, y) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120 });

test('C23 · Ctrl et molette sur une barre agrandissent le tableau', async ({ page }) => {
  await page.setViewportSize(viewport);
  const room = await workshop(page);
  await room.open(page);
  expect(await zoom(page)).toBe(100);
  const bar = await page.locator('.board-presence').boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(() => zoom(page)).toBeGreaterThan(100);
});

test('C58 · « Tout afficher » amène aussi une étape masquée au loin', async ({ page }) => {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Camille Martin');
  const area = { id: randomUUID(), type: 'frame', text: 'À révéler', x: -4000, y: -200, w: 400, h: 300 };
  const board = await plannedBoard(page, [area, note('Ici', 0, 0)], [area]);
  await board.cover('hide', area);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Alt+1');
  await expect(page.getByRole('img', { name: 'Étape masquée', exact: true })).toBeInViewport();
});

test('K38 · après un clic sur un filtre, les flèches passent d’un résultat à l’autre', async ({ page }) => {
  await page.setViewportSize(viewport);
  const room = await workshop(page, [], [note('Deux', 0, 100), note('Trois', 200, 100)]);
  await room.open(page);
  const search = await openBoardSearch(page);
  await searchChoice(search, 'Type', 'Post-it').click();
  const line = search.locator('.search-results');
  await expect(line).toContainText('3 résultats');
  await page.keyboard.press('ArrowDown');
  await expect(line).toContainText('1 sur 3');
  await page.keyboard.press('ArrowDown');
  await expect(line).toContainText('2 sur 3');
});

test('H23 · dans une fenêtre basse, le menu d’une tuile défile sans se fermer', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await registerByApi(page, 'Noé Tuile');
  await createBoardByApi(page, 'Feuille de route');
  await page.goto('/');
  const trigger = button(page, 'Actions de « Feuille de route »');
  await trigger.scrollIntoViewIfNeeded();
  // Le défilement de la page doit être retombé : lui ferme le menu, et c’est voulu.
  await page.waitForTimeout(500);
  await trigger.click();
  const menu = page.getByRole('menu').first();
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 600);
  const archive = menu.getByRole('menuitem', { name: /^Archiver/u });
  await expect(archive).toBeInViewport({ ratio: .9 });
  await page.waitForTimeout(300);
  await expect(archive).toBeVisible();
});

test('H99 · une étoile refusée ne laisse pas son message sur les autres pages', async ({ page }) => {
  await registerByApi(page, 'Noé Tuile');
  await createBoardByApi(page, 'Feuille de route');
  await page.route('**/favorite', route => route.fulfill({ status: 503, json: { error: 'Service indisponible', message: 'Service indisponible' } }));
  await page.goto('/');
  await page.getByRole('button', { name: /^Favori « Feuille de route »/u }).first().click();
  const banner = page.locator('.error-banner');
  await expect(banner).toBeVisible();
  await showHome(page, 'Tableaux');
  await expect(banner).toHaveCount(0);
});
