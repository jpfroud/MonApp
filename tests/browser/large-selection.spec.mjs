// Plus de 200 objets choisis : copier, coller, doubler et couper, chacun en une seule annulation.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));
const count = 260;

test('260 objets se copient, se doublent et se coupent, puis tout s’annule dans le même ordre', async ({ page }) => {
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
  await page.keyboard.press('Control+x');
  await total().toBe(0);
  await undo();
  await total().toBe(count);
  const place = objects => objects.map(({ id, x, y, text }) => JSON.stringify([id, x, y, text]));
  // Le serveur rend les objets du fond vers le devant : les rangs d’abord, puis l’ordre de création.
  const back = (await all()).toSorted((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  // La flèche revient après les deux objets qu’elle relie.
  const shapesOnly = objects => objects.filter(({ type }) => type !== 'arrow');
  expect(place(shapesOnly(back))).toEqual(place(shapesOnly(start)));
});

test('au-delà de 200 objets, un texte sur fond coloré arrête la copie au lieu de perdre sa couleur', async ({ page }) => {
  await registerByApi(page, 'Alix Fonds');
  const texts = Array.from({ length: 201 }, (_, at) => ({ id: randomUUID(), type: 'text', text: `t${at}`, x: (at % 20) * 70 - 700, y: Math.floor(at / 20) * 50 - 260, w: 60, h: 30 }));
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Fonds', objects: texts } })).json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 0.8 });
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + (texts[130].x + 10) * 0.8, box.y + box.height / 2 + (texts[130].y + 15) * 0.8);
  await page.getByRole('button', { name: 'Arrière-plan du texte', exact: true }).first().click();
  await page.locator('.canevif-canvas__selection-toolbar').getByRole('button', { name: /Jaune|Bleu|Menthe|Glacier/u }).first().click();
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').press('Control+a');
  await page.keyboard.press('Control+d');
  await expect(page.getByText(/une sélection se copie sans zone en grille/u)).toBeVisible();
  expect((await (await page.request.get(`/api/boards/${id}`)).json()).objects).toHaveLength(201);
});
