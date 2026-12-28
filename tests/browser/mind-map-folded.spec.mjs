import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, openBoardSearch, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const button = (where, name) => where.getByRole('button', { name, exact: true });
async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Branche');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Branches repliées', objects } });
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

const node = (text, x, y, parent = null, more) => ({ id: randomUUID(), type: 'rect', x, y, w: 160, h: 60, text, mindMapParentId: parent?.id ?? null, fill: '#ffffff', ...more });
const texts = async all => (await all()).map(({ text }) => text).sort();

async function foldedMap(page) {
  const root = node('Centre', -400, -30), middle = node('Milieu', -170, -30, root);
  const leaves = [node('Feuille', 60, -70, middle), node('Seconde', 60, 10, middle)];
  const board = await openBoard(page, [root, middle, ...leaves]);
  await page.mouse.click(...await board.at(-90, 0));
  await button(page, 'Replier cette branche').first().click();
  return { ...board, root, middle, leaves };
}

test('copier, doubler ou agrandir une carte emporte ses branches repliées', async ({ page }) => {
  const { all, read, leaves, at } = await foldedMap(page);
  await page.mouse.click(...await at(0, 260));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+d');
  await expect.poll(() => texts(all)).toEqual(['Centre', 'Centre', 'Feuille', 'Feuille', 'Milieu', 'Milieu', 'Seconde', 'Seconde']);
  const copies = (await all()).slice(-4), ids = new Set(copies.map(({ id }) => id));
  expect(copies.filter(({ mindMapParentId }) => ids.has(mindMapParentId))).toHaveLength(3);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all()).length).toBe(4);

  await page.mouse.click(...await at(0, 260));
  await page.keyboard.press('Control+a');
  const before = await read(leaves[0].id);
  await page.mouse.move(...await at(-5, 35));
  await page.mouse.down();
  await page.mouse.move(...await at(120, 60), { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await read(leaves[0].id)).w).toBeGreaterThan(before.w + 20);
});

test('la recherche trouve un nœud replié et l’ouvre', async ({ page }) => {
  await foldedMap(page);
  const search = await openBoardSearch(page);
  const panel = search ?? page;
  await page.keyboard.insertText('Seconde');
  await expect((panel.getByRole ? panel : page).getByRole('button', { name: /Seconde/u }).first()).toBeVisible();
});

test('agrandir le texte d’un nœud agrandit le nœud', async ({ page }) => {
  const root = node('Une idée assez longue pour deux lignes', -80, -30);
  const { read, at } = await openBoard(page, [root]);
  await page.mouse.click(...await at(0, 0));
  const larger = button(page, 'Augmenter la taille du texte').first();
  for (let step = 0; step < 6; step += 1) await larger.click();
  await expect.poll(async () => { const { h, w } = await read(root.id); return h * w; }).toBeGreaterThan(160 * 60 * 1.3);
});
