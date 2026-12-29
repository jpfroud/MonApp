// « Annuler » dans un planificateur : la place et la taille que le serveur y range ne sont pas un changement de quelqu’un d’autre.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { newPlanner, plannersOf } from '../../server/planner.mjs';
import { openAtStartView, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

const note = (text, x, y, fields) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 160, h: 160, ...fields });
const planner = (x, y) => { const { zone, columns } = newPlanner({ x, y }, randomUUID); return [zone, ...columns]; };

async function open(page, objects) {
  await registerByApi(page, 'Anne Planifie');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects: [note('Loin', 5000, 5000)] } })).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${board.id}`)).json();
  const laid = await page.request.post(`/api/boards/${board.id}/scene-placements`, { headers: { 'X-Canevif-Account': board.ownerId }, data: { id: randomUUID(), draftScope, action: 'place',
    scene: { objects: objects.map(({ gridArea, ...object }) => object), gridAreas: objects.flatMap(({ id, gridArea }) => gridArea ? [{ objectId: id, noteIds: gridArea.noteIds }] : []) } } });
  expect(laid.status(), await laid.text()).toBe(201);
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom: 0.8 });
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x * 0.8, box.y + box.height / 2 + y * 0.8];
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  const shape = async () => {
    const objects = await read();
    const names = new Map(objects.map(object => [object.id, object]));
    return plannersOf(objects).toSorted((a, b) => a.zone.x - b.zone.x).map(({ zone, columns }) => ({ w: Math.round(zone.w), columns: columns.map(({ text, w, gridArea }) =>
      `${text} ${Math.round(w)} : ${gridArea.noteIds.map(id => `${names.get(id)?.text} [${(names.get(id)?.tags ?? []).join(', ')}]`).join(' ; ')}`) }));
  };
  return { at, read, shape,
    async drag(from, to) { await page.mouse.move(...at(...from)); await page.mouse.down(); await page.mouse.move(...at(...to), { steps: 6 }); await page.mouse.up(); },
    async undo() { await undoReady(page); await page.keyboard.press('Control+z'); },
    async redo() { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}
const title = ({ x, y }) => [x + 60, y - 20];

for (const filled of [false, true]) test(`une colonne ${filled ? 'aux étiquettes à part' : 'vide'}, dupliquée, s’annule et se rétablit`, async ({ page }) => {
  const objects = planner(-500, -300);
  const card = note('Carte', objects[1].x + 20, objects[1].y + 20, { frameParentId: objects[1].id, tags: ['fait', 'Client'] });
  if (filled) objects[1].gridArea.noteIds.push(card.id);
  const f = await open(page, filled ? [...objects, card] : objects);
  const before = await f.shape();
  await page.mouse.click(...f.at(...title(objects[1])));
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await f.shape())[0].columns.length).toBe(4);
  const doubled = await f.shape();
  await page.keyboard.press('Escape');
  await f.undo();
  await expect.poll(f.shape).toEqual(before);
  await f.redo();
  await expect.poll(f.shape).toEqual(doubled);
});

test('une colonne coupée puis collée : deux annulations rendent le planificateur d’avant', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const objects = planner(-500, -300);
  const [zone, first] = objects;
  const card = note('Carte', first.x + 20, first.y + 20, { frameParentId: first.id, tags: ['À faire'] });
  first.gridArea.noteIds.push(card.id);
  const f = await open(page, [...objects, card]);
  const before = await f.shape();
  expect(before[0].w).toBe(Math.round(zone.w));
  await page.mouse.click(...f.at(...title(first)));
  await page.keyboard.press('Control+x');
  // La zone et ses colonnes, avec leur carte.
  const count = () => expect.poll(async () => (await f.read()).filter(({ text }) => text !== 'Loin').length);
  await count().toBe(3);
  await page.mouse.move(...f.at(zone.x + 440, zone.y + 300));
  await page.keyboard.press('Control+v');
  await count().toBe(5);
  await f.undo();
  await count().toBe(3);
  await f.undo();
  await expect.poll(f.shape).toEqual(before);
});

test('un post-it déposé puis repris retrouve l’étiquette que la colonne avait retirée', async ({ page }) => {
  const objects = planner(-500, -300);
  const loose = note('Rapport', 300, -200, { tags: ['Fait', 'Urgent'] });
  const f = await open(page, [...objects, loose]);
  await f.drag([380, -120], [objects[1].x + 100, objects[1].y + 200]);
  await expect.poll(async () => (await f.shape())[0].columns[0]).toContain('Rapport [Urgent, À faire]');
  await f.undo();
  await expect.poll(async () => (await f.read()).find(({ id }) => id === loose.id)).toMatchObject({ x: 300, y: -200, tags: ['Fait', 'Urgent'] });
  await f.redo();
  await expect.poll(async () => (await f.shape())[0].columns[0]).toContain('Rapport [Urgent, À faire]');
});

test('annuler le dépôt d’une carte large rend aux colonnes leur largeur', async ({ page }) => {
  const objects = planner(-500, -300);
  const wide = note('Large', 300, -200, { w: 170 });
  const f = await open(page, [...objects, wide]);
  const before = await f.shape();
  await f.drag([380, -120], [objects[1].x + 100, objects[1].y + 200]);
  await expect.poll(async () => (await f.shape())[0].w).toBeGreaterThan(before[0].w);
  await f.undo();
  await expect.poll(f.shape).toEqual(before);
});

test('deux planificateurs côte à côte gardent chacun leurs colonnes', async ({ page }) => {
  const [left, right] = [planner(-700, -300), planner(-700 + planner(0, 0)[0].w + 24, -300)];
  const f = await open(page, [...left, ...right]);
  const before = await f.shape();
  await page.mouse.click(...f.at(left[0].x + 80, left[0].y + 35));
  await page.getByRole('button', { name: 'Ajouter une colonne', exact: true }).click();
  await expect.poll(async () => (await f.shape()).map(({ columns }) => columns.length)).toEqual([4, 3]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await f.undo();
  await expect.poll(f.shape).toEqual(before);
});
