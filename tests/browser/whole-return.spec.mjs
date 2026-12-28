// Supprimer puis annuler, à l’écran : l’objet revient avec ce qui lui était lié.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';
import { item } from './undo-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

async function open(page, objects) {
  await registerByApi(page, 'Anne Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Retour', objects } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  return { id: board.id, ownerId: board.ownerId, read, at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y],
    async undo() { await undoReady(page); await page.keyboard.press('Control+z'); }, async redo() { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}

test('une image recadrée, supprimée puis remise, garde son original et son recadrage s’annule encore', async ({ page }) => {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [400, 200];
    const context = canvas.getContext('2d');
    for (let x = 0; x < 8; x += 1) { context.fillStyle = `hsl(${x * 45} 65% 50%)`; context.fillRect(x * 50, 0, 50, 200); }
    return canvas.toDataURL();
  });
  const image = item('image', -200, -100, 400, 200, { url });
  const f = await open(page, [image]);
  const width = async () => Math.round((await f.read())[0]?.w ?? 0);
  const start = page.getByRole('button', { name: 'Recadrer l’image', exact: true });
  const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
  await page.mouse.click(...f.at(0, 0));
  await start.click();
  await page.getByRole('button', { name: 'Bord gauche' }).focus();
  for (let step = 0; step < 20; step += 1) await page.keyboard.press('Shift+ArrowRight');
  await expect(bar.getByText('200 × 200 px')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(width).toBe(200);
  await page.keyboard.press('Delete');
  await expect.poll(width).toBe(0);
  await f.undo();
  await expect.poll(width).toBe(200);
  await page.mouse.click(...f.at(100, 0));
  await start.click();
  await bar.getByRole('button', { name: 'Image entière' }).click();
  await expect(bar.getByText('400 × 200 px')).toBeVisible();
  await page.keyboard.press('Escape');
  await f.undo();
  await expect.poll(width).toBe(400);
  expect((await f.read())[0].url).toBe(url);
  await f.redo();
  await expect.poll(width).toBe(200);
});

test('une zone du plan supprimée puis remise retrouve son étape, sans recharger', async ({ page }) => {
  const zones = [0, 1, 2].map(index => item('frame', -600 + index * 400, -200, 350, 300, { text: `Zone ${index}` }));
  const f = await open(page, zones);
  const path = `/api/boards/${f.id}/presentation-outline`;
  const headers = { 'X-Canevif-Account': f.ownerId, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Titles': '1' };
  const plan = async () => (await (await page.request.get(path, { headers })).json()).outline;
  for (const { id: objectId } of zones) {
    const { draftScope, revision } = await (await page.request.get(`/api/boards/${f.id}`)).json();
    expect((await page.request.patch(path, { headers, data: { action: 'add', objectId, kind: 'frame', expectedVersion: (await plan()).version, draftScope, observedRevision: revision } })).status()).toBe(200);
  }
  await page.getByRole('button', { name: 'Plan de présentation', exact: true }).click();
  const steps = page.getByRole('list', { name: 'Étapes du plan de présentation', exact: true }).getByRole('listitem');
  await expect(steps).toContainText(['Zone 0', 'Zone 1', 'Zone 2']);
  await page.mouse.click(...f.at(-25, -200));
  await page.keyboard.press('Delete');
  await expect(steps).toHaveCount(2);
  await f.undo();
  await expect(steps).toContainText(['Zone 0', 'Zone 1', 'Zone 2']);
  expect((await plan()).steps.map(({ id }) => id)).toEqual(zones.map(({ id }) => id));
});
