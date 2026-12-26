import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

// Une colonne de bilan : trois post-it de front, la place d’une rangée dessous, une autre colonne à droite.
const area = { id: randomUUID(), type: 'frame', text: 'Ce qui nous a portés', x: -400, y: -240, w: 600, h: 476 };
const beside = { id: randomUUID(), type: 'frame', text: 'Ce qui nous a freinés', x: 240, y: -240, w: 200, h: 476 };
const row = [0, 1, 2].map(index => ({ id: randomUUID(), type: 'sticky', text: `Idée ${index + 1}`, x: -368 + index * 184, y: -156, w: 168, h: 168,
  fill: '#c8edcd', frameParentId: area.id }));

async function board(page) {
  await registerByApi(page, 'Anne Bilan');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const response = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Bilan de recette',
    scene: { objects: [area, beside, ...row], textFormats: [] } } });
  expect(response.status()).toBe(201);
  const path = `/api/boards/${(await response.json()).board.id}`;
  expect((await page.request.put(`${path}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${path.split('/').at(-1)}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return async () => (await (await page.request.get(path, { headers })).json()).objects;
}

test('dans une zone dont la rangée est pleine, Tab continue dessous au lieu de sauter les colonnes voisines', async ({ page }) => {
  const objects = await board(page);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2 + row[1].x + 84, box.y + box.height / 2 + row[1].y + 84);
  const field = page.getByTestId('canvas-text-editor');
  await expect(field).toHaveValue('Idée 2');
  await field.press('End');
  for (const text of ['Idée 4', 'Idée 5']) {
    await field.press('Tab');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await page.keyboard.insertText(text);
  }
  await page.keyboard.press('Escape');
  const added = async () => (await objects()).filter(({ text }) => ['Idée 4', 'Idée 5'].includes(text))
    .sort((a, b) => a.x - b.x).map(({ text, x, y, frameParentId }) => ({ text, x, y, frameParentId }));
  await expect.poll(added).toEqual([{ text: 'Idée 4', x: -368, y: 36, frameParentId: area.id }, { text: 'Idée 5', x: -176, y: 36, frameParentId: area.id }]);
});
