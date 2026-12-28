import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const button = (where, name) => where.getByRole('button', { name, exact: true });
const choose = async (page, menu, choice) => {
  await button(page, menu).click();
  await page.getByRole('menuitemradio', { name: choice, exact: true }).click();
};

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Voisin');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Liaisons voisines', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  const read = async key => (await all()).find(object => object.id === key);
  const at = async (x, y) => {
    const box = await page.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { id, all, read, at };
}

const rect = (x, y, text, more) => ({ id: randomUUID(), type: 'rect', x, y, w: 120, h: 80, text, fill: '#d7e7ff', ...more });
const link = (from, to, more) => ({ id: randomUUID(), type: 'connector', x: 0, y: 0, w: 1, h: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  fromId: from.id, toId: to.id, lineAnchors: 'outline', lineRoute: 'straight', ...more });

test('plusieurs connecteurs choisis changent ensemble de style, de bouts et de trajet', async ({ page }) => {
  const [a, b, c, d] = [rect(-300, -160, 'Un'), rect(100, -160, 'Deux'), rect(-300, 60, 'Trois'), rect(100, 100, 'Quatre')];
  const lines = [link(a, b), link(c, d, { linePattern: 'dotted' })];
  const { read, at } = await openBoard(page, [a, b, c, d, ...lines]);
  await page.mouse.click(...await at(0, -120));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await at(-40, 120));
  await page.keyboard.up('Shift');
  const both = async () => Promise.all(lines.map(({ id }) => read(id)));
  await choose(page, 'Style du trait', 'Tirets');
  await expect.poll(async () => (await both()).map(line => line.linePattern)).toEqual(['dashed', 'dashed']);
  await choose(page, 'Trajet', 'À angle droit');
  await expect.poll(async () => (await both()).map(line => line.lineRoute)).toEqual(['elbow', 'elbow']);
  await choose(page, 'Arrivée du trait', 'Cercle');
  await expect.poll(async () => (await both()).map(line => line.endTip)).toEqual(['circle', 'circle']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await both()).map(line => line.lineRoute)).toEqual(['straight', 'straight']);
});

test('Maj redresse un connecteur tracé dans le vide', async ({ page }) => {
  const { all, at } = await openBoard(page, []);
  await page.keyboard.press('l');
  await page.mouse.move(...await at(-100, -50));
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(...await at(100, -20), { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await all()).map(({ h }) => Math.round(h))).toEqual([0]);
});

test('supprimer un objet relié et déplacé laisse la flèche en place, et l’annulation la rattache', async ({ page }) => {
  const a = rect(-300, -40, 'Départ'), b = rect(60, -40, 'Arrivée'), line = link(a, b);
  const { read, at } = await openBoard(page, [a, b, line]);
  await page.mouse.move(...await at(80, -30));
  await page.mouse.down();
  await page.mouse.move(...await at(180, 130), { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await read(b.id)).y).toBeGreaterThan(100);
  const moved = await read(b.id);
  await page.keyboard.press('Delete');
  await expect.poll(() => read(b.id)).toBeUndefined();
  const free = await read(line.id);
  const end = { x: free.x + free.points[1].x, y: free.y + free.points[1].y };
  expect(Math.abs(end.x - moved.x)).toBeLessThan(60);
  expect(Math.abs(end.y - moved.y)).toBeLessThan(60);
  await page.keyboard.press('Control+z');
  expect((await read(line.id)).toId).toBe(b.id);
  await expect.poll(async () => (await read(b.id))?.x).toBe(moved.x);
  await expect.poll(async () => (await read(line.id)).points, 'ses points d’avant aussi').toEqual(line.points);
});

test('deux clics sur le même point de connexion rangent les objets l’un à côté de l’autre', async ({ page }) => {
  const source = rect(-300, -40, 'Racine');
  const { all, at } = await openBoard(page, [source]);
  for (const count of [2, 3]) {
    await page.mouse.click(...await at(-240, 0));
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await expect.poll(async () => (await all()).filter(({ type }) => type === 'rect').length).toBe(count);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  const [first, second] = (await all()).filter(({ id, type }) => type === 'rect' && id !== source.id);
  expect(second.x).toBe(first.x);
  expect(Math.abs(second.y - first.y)).toBeGreaterThanOrEqual(80);
});
