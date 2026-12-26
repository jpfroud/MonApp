import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const button = (page, name) => page.getByRole('button', { name, exact: true });
const canvasOf = page => page.getByTestId('board-canvas');
const node = (text, x, y, parent = null, more = {}) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x, y, w: 176, h: 56, text,
  mindMapParentId: parent?.id ?? null, ...more });

async function openBoard(page, objects) {
  await registerByApi(page, 'Camille Liaison');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Libellés', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  const views = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const frame = String(payload).startsWith('{') ? JSON.parse(String(payload)) : {};
    if (frame.type === 'view') views.push(frame.view);
  }));
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
  const read = async key => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === key);
  const at = async (left, top) => {
    const box = await canvasOf(page).boundingBox(), view = views.at(-1);
    return [box.x + box.width / 2 + (left - view.x) * view.zoom, box.y + box.height / 2 + (top - view.y) * view.zoom];
  };
  const drag = async (from, to) => {
    await page.mouse.move(...await at(...from));
    await page.mouse.down();
    await page.mouse.move(...await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 4 });
    await page.mouse.move(...await at(...to), { steps: 4 });
    await page.mouse.up();
  };
  return { read, at, drag };
}

test('a connector label slides along its line, snaps back to the middle and undoes in one step', async ({ page }) => {
  const link = { id: randomUUID(), type: 'connector', x: -200, y: 0, w: 400, h: 0, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }], text: 'mène à' };
  const { read, at, drag } = await openBoard(page, [link]);
  const place = () => read(link.id).then(object => object.labelPosition);
  await page.mouse.click(...await at(-120, 0));
  await expect(button(page, 'Place du libellé')).toBeVisible();
  await drag([0, 0], [100, 30]);
  await expect.poll(place).toBeCloseTo(0.75, 1);
  expect(await read(link.id)).toMatchObject({ x: -200, y: 0, w: 400, h: 0 });
  // Le libellé s’attrape là où il est, et son ancienne place est libre.
  await drag([100, 0], [-80, 0]);
  await expect.poll(place).toBeCloseTo(0.3, 1);
  await drag([-80, 0], [4, 5]);
  await expect.poll(place).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(place).toBeCloseTo(0.3, 1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(place).toBeUndefined();
  // Échap rend le libellé sans rien écrire.
  await page.mouse.move(...await at(0, 0));
  await page.mouse.down();
  await page.mouse.move(...await at(120, 0), { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await button(page, 'Place du libellé').click();
  await page.getByRole('menuitemradio', { name: 'Près de l’arrivée' }).click();
  await expect.poll(place).toBe(0.8);
});

test('a mind-map branch takes a label from a double click, slides along it and goes away', async ({ page }) => {
  const centre = node('Centre', -288, -28), idea = node('Idée', 112, -28, centre);
  const { read, at, drag } = await openBoard(page, [centre, idea]);
  const label = () => read(idea.id).then(object => object.mindMapBranchLabel);
  await page.mouse.dblclick(...await at(-60, 0));
  const field = page.getByRole('textbox', { name: 'Étiquette de la liaison' });
  await expect(field).toBeFocused();
  await page.keyboard.insertText('parce que');
  await page.keyboard.press('Enter');
  await expect.poll(label).toEqual({ text: 'parce que' });
  await drag([0, 0], [60, 10]);
  await expect.poll(async () => (await label()).labelPosition).toBeGreaterThan(0.6);
  await button(page, 'Modifier l’étiquette de la liaison').click();
  await field.fill('abandonné');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await button(page, 'Retirer l’étiquette').click();
  await expect.poll(label).toBeUndefined();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await label())?.text).toBe('parce que');
  expect((await read(idea.id)).mindMapParentId).toBe(centre.id);
});
