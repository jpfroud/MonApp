// La liaison tombe pendant un déplacement, un étirement ou un tracé : lâché, le geste reste à l’écran et s’enregistre au retour, comme s’il avait commencé hors ligne.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serializeTableText } from '../../server/table-text.mjs';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const sticky = (text, x, y, more) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120, color: '#ff5d8f', ...more });

async function board(page, objects) {
  const receipts = await slowReceipts(page);
  await registerByApi(page, 'Anne Coupure');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Geste coupé', objects } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const places = async () => {
    const saved = (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
    return objects.map(({ id }) => { const { x, y } = saved.find(object => object.id === id); return [x, y]; });
  };
  /** Appuie, déplace, coupe, lâche, puis laisse la liaison revenir. */
  async function through(from, to) {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 4 });
    await receipts.down();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await page.mouse.move(...at(...to), { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    receipts.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  }
  const quiet = () => expect(page.getByText(/ne peut plus être confirmé|a changé pendant le déplacement/u)).toHaveCount(0);
  return { id, at, places, through, quiet, page };
}

test('une note, puis deux notes ensemble', async ({ page }) => {
  const { places, through, quiet } = await board(page, [sticky('Une', -400, -200), sticky('Deux', -400, 60)]);
  await through([-340, -120], [-140, -60]);
  await quiet();
  await expect.poll(places).toEqual([[-200, -140], [-400, 60]]);
  await page.getByTestId('board-canvas').press('ControlOrMeta+a');
  await through([-140, -60], [60, 0]);
  await quiet();
  await expect.poll(places).toEqual([[0, -80], [-200, 120]]);
});

test('une zone avec son contenu', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', x: -420, y: -220, w: 320, h: 300, text: 'Zone' };
  const { places, through, quiet } = await board(page, [zone, sticky('Dedans', -320, -120, { frameParentId: zone.id })]);
  await through([-400, 60], [-200, 120]);
  await quiet();
  await expect.poll(places).toEqual([[-220, -160], [-120, -60]]);
});

test('une zone étirée jusqu’à une note', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', x: -420, y: -220, w: 320, h: 300, text: 'Zone' };
  const [near, far] = [sticky('Voisine', -60, -120), sticky('Loin', 300, -120)];
  const { id, at, through, quiet } = await board(page, [zone, near, far]);
  await page.mouse.click(...at(-400, 60));
  await through([-100, 80], [100, 120]);
  await quiet();
  await expect(page.getByText('Revenez à l’édition du tableau connecté pour modifier cette zone.')).toHaveCount(0);
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === zone.id)).toMatchObject({ x: -420, y: -220, w: 520, h: 340 });
  // Au retour, elle prend la note qu’elle couvre maintenant, comme en direct.
  const parents = async () => { const { objects } = await (await page.request.get(`/api/boards/${id}`)).json(); return [near, far].map(note => objects.find(object => object.id === note.id).frameParentId ?? null); };
  await expect.poll(parents).toEqual([zone.id, null]);
  // Un seul « Annuler » défait l’étirement et ce qu’il a pris ; « Rétablir » rend les deux.
  const width = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === zone.id).w;
  await page.getByTestId('board-canvas').press('ControlOrMeta+z');
  await expect.poll(async () => [await width(), ...await parents()]).toEqual([320, null, null]);
  await page.getByTestId('board-canvas').press('ControlOrMeta+Shift+z');
  await expect.poll(async () => [await width(), ...await parents()]).toEqual([520, zone.id, null]);
  // Rétrécie sans liaison, elle la rend.
  await through([100, 120], [-150, 80]);
  await quiet();
  await expect.poll(parents).toEqual([null, null]);
});

test('une zone étirée puis une note amenée dedans, le tout sans liaison', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', x: -420, y: -220, w: 320, h: 300, text: 'Zone' };
  const [near, far] = [sticky('Voisine', -60, -120), sticky('Loin', 300, -120)], inner = sticky('Dedans', -400, -200, { frameParentId: zone.id });
  const receipts = await slowReceipts(page);
  await registerByApi(page, 'Anne Coupure');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Geste coupé', objects: [zone, inner, near, far] } })).json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const drag = async (from, to) => {
    const at = ([x, y]) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    await page.mouse.move(...at(from)); await page.mouse.down(); await page.mouse.move(...at(to), { steps: 6 }); await page.mouse.up();
  };
  await page.mouse.click(box.x + box.width / 2 - 400, box.y + box.height / 2 + 60);
  await receipts.down();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await drag([-100, 80], [120, 120]);
  await drag([360, -60], [40, 60]);
  await drag([0, -60], [-20, -110]);
  // L’autre bord suit : la même largeur, plus à droite, reste un étirement.
  await page.mouse.click(box.x + box.width / 2 - 200, box.y + box.height / 2 + 60);
  await drag([-420, -60], [-200, -60]);
  receipts.up();
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  await expect.poll(async () => { const { objects } = await (await page.request.get(`/api/boards/${id}`)).json(); return [near, far].map(note => objects.find(object => object.id === note.id).frameParentId ?? null); }).toEqual([zone.id, zone.id]);
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === inner.id).frameParentId ?? null).toBeNull();
  await expect(page.getByText('Attendez la fin de la synchronisation')).toHaveCount(0);
});

test('un tableau avec la note posée dessus', async ({ page }) => {
  const table = { id: randomUUID(), type: 'table', x: -420, y: -220, w: 400, h: 300, text: serializeTableText([['', ''], ['', '']]) };
  const { places, through, quiet } = await board(page, [table, sticky('Dessus', -400, -200, { w: 100, h: 100 })]);
  await through([-60, 40], [140, 100]);
  await quiet();
  await expect.poll(places).toEqual([[-220, -160], [-200, -140]]);
});

test('une flèche entre deux notes', async ({ page }) => {
  const objects = [sticky('Une', -400, -200), sticky('Deux', 200, -200)];
  const { through, page: { request }, id } = await board(page, objects);
  await page.getByTestId('board-canvas').press('l');
  await through([-280, -140], [230, -140]);
  await expect.poll(async () => (await (await request.get(`/api/boards/${id}`)).json()).objects.filter(({ type }) => type === 'connector'))
    .toMatchObject([{ fromId: objects[0].id, toId: objects[1].id }]);
});

test('une flèche partie d’une note que quelqu’un d’autre modifie pendant le tracé', async ({ page, browser, baseURL }) => {
  const objects = [sticky('Une', -400, -200), sticky('Deux', 200, -200)];
  const { at, id } = await board(page, objects);
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await grantByApi(page, id, await registerByApi(other, 'Bruno Voisin'), 'editor');
    await other.goto('/');
    await page.getByTestId('board-canvas').press('l');
    await page.mouse.move(...at(-280, -140));
    await page.mouse.down();
    await page.mouse.move(...at(0, -160), { steps: 4 });
    await writeAs(other, id, { kind: 'update', objectId: objects[0].id, patch: { text: 'Une, revue' } });
    await page.waitForTimeout(500);
    await page.mouse.move(...at(230, -140), { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.filter(({ type }) => type === 'connector'))
      .toMatchObject([{ fromId: objects[0].id, toId: objects[1].id }]);
  } finally { await context.close(); }
});
