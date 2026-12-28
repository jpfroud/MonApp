// Plus de 200 objets choisis : copier, coller, doubler, couper et grouper, chacun en une seule annulation.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));
const count = 260;

test('260 objets se copient, se doublent, se coupent et se groupent, puis tout s’annule', async ({ page }) => {
  test.setTimeout(120_000);
  await registerByApi(page, 'Alix Atelier');
  const shapes = Array.from({ length: count - 1 }, (_, at) => ({ id: randomUUID(), type: at % 2 ? 'rect' : 'sticky', text: `n${at}`, x: (at % 26) * 60 - 780, y: Math.floor(at / 26) * 60 - 300, w: 50, h: 50 }));
  const line = { id: randomUUID(), type: 'arrow', x: 0, y: 0, w: 10, h: 10, fromId: shapes[0].id, toId: shapes.at(-1).id };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Atelier', objects: [...shapes, line] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.5 });
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const total = () => expect.poll(async () => (await all()).length, { timeout: 20_000 });
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const start = await all();
  await page.getByTestId('board-canvas').press('Control+a');

  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await total().toBe(2 * count);
  const copies = (await all()).slice(count), ids = new Set(copies.map(copy => copy.id)), copied = copies.find(({ type }) => type === 'arrow');
  expect([ids.has(copied.fromId), ids.has(copied.toId)]).toEqual([true, true]);
  await undo();
  await total().toBe(count);

  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+d');
  await total().toBe(2 * count);
  await undo();
  await total().toBe(count);

  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+g');
  await expect.poll(async () => { const groups = (await all()).map(({ groupId }) => groupId); return [groups.every(Boolean), new Set(groups).size]; }, { timeout: 20_000 }).toEqual([true, 1]);
  await undo();
  await expect.poll(async () => (await all()).filter(({ groupId }) => groupId).length, { timeout: 20_000 }).toBe(0);

  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+x');
  await total().toBe(0);
  await undo();
  await total().toBe(count);
  const place = objects => objects.map(({ id, x, y, text }) => JSON.stringify([id, x, y, text])).sort();
  expect(place(await all())).toEqual(place(start));
});
