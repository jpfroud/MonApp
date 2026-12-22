import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, showObjectProperties } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const area = { id: randomUUID(), type: 'frame', text: 'Atelier', x: -400, y: -250, w: 800, h: 500 };

async function open(page, object) {
  await registerByApi(page, 'Camille');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Contenu créé', objects: [area, object] } })).json();
  await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(500);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const others = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.filter(({ id }) => id !== area.id && id !== object.id);
  return { others, at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y] };
}

test('une forme reliée à une forme de la zone appartient à la même zone', async ({ page }) => {
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Départ', x: -300, y: -60, w: 140, h: 100, frameParentId: area.id };
  const { others, at } = await open(page, shape);
  await page.mouse.click(...at(-280, -40));
  await showObjectProperties(page);
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await properties.locator('summary').filter({ hasText: /^Formes connectées$/u }).press('Enter');
  await properties.getByRole('button', { name: 'À droite', exact: true }).press('Enter');
  // Un connecteur attaché des deux côtés suit ses formes, sans appartenir lui-même à la zone.
  await expect.poll(async () => (await others()).map(({ type, frameParentId }) => [type, frameParentId ?? null]).sort())
    .toEqual([['connector', null], ['rect', area.id]]);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await others()).length).toBe(0);
});

test('un post-it mis en forme et collé dans la zone lui appartient, avec sa mise en forme', async ({ page }) => {
  const note = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -300, y: -100, w: 150, h: 150, frameParentId: area.id };
  const { others, at } = await open(page, note);
  await page.mouse.dblclick(...at(-225, -25));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+i');
  await page.mouse.click(...at(300, 340));
  await expect(page.locator('.monapp-canvas__editor')).toHaveCount(0);
  await page.mouse.click(...at(-225, -25));
  await expect(page.getByRole('button', { name: 'Étiquettes du post-it', exact: true })).toBeVisible();
  await page.keyboard.press('Control+c');
  await page.mouse.move(...at(150, 60));
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await others()).map(({ type, text, frameParentId }) => [type, text, frameParentId ?? null])).toEqual([['sticky', 'Idée', area.id]]);
  await page.screenshot({ path: test.info().outputPath('collage.png') });
});
