import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });
const ink = [209, 54, 120];

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

/** Boîte des pixels de cette couleur sur le tableau, en pixels de la page. */
const inkBox = page => page.getByTestId('board-canvas').evaluate((canvas, [r, g, b]) => {
  const { width, height, clientWidth } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let index = 0; index < data.length; index += 4) {
    if (Math.abs(data[index] - r) > 6 || Math.abs(data[index + 1] - g) > 6 || Math.abs(data[index + 2] - b) > 6) continue;
    const x = index / 4 % width, y = Math.floor(index / 4 / width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const scale = clientWidth / width;
  return { w: Math.round((right - left) * scale), h: Math.round((bottom - top) * scale) };
}, ink);

test('the linked copy of an area bends its connectors like the original', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', x: 100, y: 100, w: 640, h: 400, text: 'Parcours' };
  const card = x => ({ id: randomUUID(), type: 'rect', frameParentId: zone.id, x, y: 330, w: 100, h: 70 });
  const [first, second] = [card(150), card(590)];
  const line = { id: randomUUID(), type: 'connector', frameParentId: zone.id, fromId: first.id, toId: second.id, x: 200, y: 365, w: 440, h: 0,
    points: [{ x: 0, y: 0 }, { x: 440, y: 0 }], lineAnchors: 'outline', lineRoute: 'curve', stroke: '#d13678', strokeWidth: 4,
    lineStartArrow: 'arrow', lineEndArrow: 'arrow', startTip: 'circle', endTip: 'diamond', bend: { x: 0, y: -.45 } };
  await registerByApi(page, 'Lina Courbe');
  const { board: source } = await json(await page.request.post('/api/boards/import', { data: { name: 'Origine', objects: [zone, first, second, line] } }), 201);
  const { board: target } = await json(await page.request.post('/api/boards/import', { data: { name: 'Copie', objects: [] } }), 201);
  const { draftScope } = await json(await page.request.get(`/api/boards/${target.id}`));
  const { user } = await json(await page.request.get('/api/auth/me'));
  await json(await page.request.post(`/api/boards/${target.id}/synced-copies`, { headers: { 'X-Canevif-Account': user.id },
    data: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: zone.id, draftScope, x: 100, y: 100 } }), 201);
  const boxes = [];
  for (const { id } of [source, target]) {
    await json(await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect.poll(async () => (await inkBox(page)).h).toBeGreaterThan(100);
    boxes.push(await inkBox(page));
  }
  expect(Math.abs(boxes[1].h - boxes[0].h)).toBeLessThanOrEqual(2);
  expect(Math.abs(boxes[1].w - boxes[0].w)).toBeLessThanOrEqual(2);
});
