// Un texte importé à une hauteur qui n’est pas la sienne la retrouve à l’annulation ; « Tout sélectionner » ouvre les branches repliées.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, openBoardSearch, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));
const button = (where, name) => where.getByRole('button', { name, exact: true });

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Retour');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Retours', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { all: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects, click: (x, y, options) => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 + y, options),
    dblclick: (x, y) => page.mouse.dblclick(box.x + box.width / 2 + x, box.y + box.height / 2 + y) };
}

for (const [name, turn] of [['droit', {}], ['tourné', { rotation: 30, rotationActive: true }]]) {
  for (const change of ['une taille', 'une frappe']) test(`un texte ${name} importé trop haut reprend sa hauteur quand ${change} s’annule`, async ({ page }) => {
    const { all, click, dblclick } = await openBoard(page, [{ id: randomUUID(), type: 'text', text: 'Bonjour', x: -100, y: -80, w: 200, h: 166.25, ...turn }]);
    const place = async () => { const [{ x, y, w, h, text }] = await all(); return [x, y, w, h].map(value => Math.round(value * 100) / 100).concat(text); };
    const start = await place();
    if (change === 'une taille') {
      await click(0, 0);
      await button(page, 'Augmenter la taille du texte').click();
    } else {
      await dblclick(0, 0);
      await page.keyboard.press('Control+End');
      await page.keyboard.insertText(' à tous');
      await page.keyboard.press('Escape');
    }
    await expect.poll(async () => (await place())[3]).toBeLessThan(100);
    const changed = await place();
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(place).toEqual(start);
    await redoReady(page);
    await page.keyboard.press('Control+y');
    await expect.poll(place).toEqual(changed);
  });
}

test('un texte importé trop haut, supprimé puis rendu, garde sa hauteur', async ({ page }) => {
  const { all, click } = await openBoard(page, [{ id: randomUUID(), type: 'text', text: 'texte', x: -100, y: -80, w: 139.25, h: 166.25, rotation: -27.25, rotationActive: true }]);
  const start = await all();
  await click(-30, 0);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await all()).length).toBe(0);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all()).length).toBe(1);
  // La mesure suivait le retour : lui laisser le temps d’arriver.
  await page.waitForTimeout(800);
  expect(await all()).toEqual(start);
});

test('« Tout sélectionner » ouvre les branches repliées et choisit autant d’objets que la recherche en compte', async ({ page }) => {
  const node = (text, x, y, parent = null) => ({ id: randomUUID(), type: 'rect', x, y, w: 160, h: 60, text, mindMapParentId: parent?.id ?? null, fill: '#ffffff' });
  const root = node('piste centre', -450, -30), middle = node('piste milieu', -240, -30, root), leaves = [node('piste une', -30, -70, middle), node('piste deux', -30, 10, middle)];
  const { all, click } = await openBoard(page, [root, middle, ...leaves]);
  await click(-160, 0);
  await button(page, 'Replier cette branche').first().click();
  const panel = await openBoardSearch(page);
  await panel.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill('piste');
  await expect(panel.locator('.outline-row')).toHaveCount(4);
  await button(panel, 'Tout sélectionner').click();
  await expect(panel.locator('.outline-row .is-selected')).toHaveCount(4);
  await page.getByTestId('board-canvas').press('ArrowDown');
  await expect.poll(async () => (await all()).filter(({ id, y }) => y !== [root, middle, ...leaves].find(former => former.id === id).y).length).toBe(4);
});
