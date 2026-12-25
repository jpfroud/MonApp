import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 }, reducedMotion: 'reduce' });

const note = (text, x, y, extra = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 100, ...extra });

async function boardWith(page, objects, textFormats) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: textFormats
    ? { format: 'canevif-board', version: 2, name: 'Déplacer et copier', scene: { objects, textFormats } } : { name: 'Déplacer et copier', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return { board: board.id, canvas: page.getByTestId('board-canvas') };
}

const scene = async (page, board) => (await page.request.get(`/api/boards/${board}`)).json();

async function screenPoint(canvas, { x, y }) {
  const surface = await canvas.boundingBox();
  return { x: surface.x + surface.width / 2 + x, y: surface.y + surface.height / 2 + y };
}

async function drag(page, canvas, from, dx, dy, keys = []) {
  const start = await screenPoint(canvas, from);
  await page.mouse.move(start.x, start.y);
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.down();
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 5 });
  await page.mouse.up();
  for (const key of keys) await page.keyboard.up(key);
}
const saved = async (page, board, id) => (await scene(page, board)).objects.find(object => object.id === id);
/** La copie attendue garde le contenu et la place relative de l’original, qui n’a pas bougé. */
async function expectCopies(page, board, sources, dx, dy) {
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(sources.length * 2);
  const { objects } = await scene(page, board);
  const known = new Set(sources.map(({ id }) => id));
  const at = list => list.map(({ type, x, y }) => `${type} ${Math.round(x)} ${Math.round(y)}`).sort();
  expect(at(objects.filter(({ id }) => known.has(id)))).toEqual(at(sources));
  expect(at(objects.filter(({ id }) => !known.has(id)))).toEqual(at(sources.map(source => ({ ...source, x: source.x + dx, y: source.y + dy }))));
  return objects.filter(({ id }) => !known.has(id));
}

test('a note snaps to its neighbour from the first day, even after an older grid setting; Ctrl lets it go', async ({ page }) => {
  await registerByApi(page, 'Anne Repères');
  const { user: account } = await (await page.request.get('/api/auth/me')).json();
  await page.addInitScript(id => localStorage.setItem(`canevif.grid-preferences.v1:${id}`, JSON.stringify({ style: 'dots', snap: false, align: false })), account.id);
  const [fixed, pulled] = [note('Fixe', -300, -100), note('Tirée', 0, 40)];
  const { board, canvas } = await boardWith(page, [fixed, pulled]);
  await drag(page, canvas, { x: 60, y: 60 }, 30, -137);
  await expect.poll(async () => (await saved(page, board, pulled.id)).y).toBe(-100);
  await drag(page, canvas, { x: 90, y: -80 }, 0, 4, ['Control']);
  await expect.poll(async () => (await saved(page, board, pulled.id)).y).toBe(-96);
});

const image = { type: 'image', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', text: undefined };
const groupId = randomUUID();
const area = { id: randomUUID(), type: 'frame', text: 'Zone', x: -320, y: -160, w: 300, h: 240 };
const [first, second] = [note('A', -300, -100), note('B', -100, 0)];
const cases = {
  'a group': [note('Un', -300, -100, { groupId }), { ...note('Deux', -140, -60, { groupId }), type: 'rect' }],
  'an image': [{ ...note('', -300, -100), ...image }],
  'a star': [{ ...note('Étoile', -300, -100), type: 'rect', shape: 'star' }],
  'a table': [{ ...note('A\tB\nC\tD', -300, -100, { w: 240, h: 120 }), type: 'table' }],
  'a drawing': [{ id: randomUUID(), type: 'pen', x: -300, y: -100, w: 90, h: 60, points: [{ x: 0, y: 0 }, { x: 90, y: 60 }] }],
  'a free line': [{ id: randomUUID(), type: 'line', x: -300, y: -100, w: 120, h: 80 }],
  'a locked note': [note('Fermée', -300, -100, { locked: true })],
  'an area with its content, pulled by its empty inside': [area, note('Dedans', -300, -100, { frameParentId: area.id })],
};
const grips = { 'a star': { x: -240, y: -50 }, 'a drawing': { x: -255, y: -70 }, 'a free line': { x: -240, y: -60 }, 'an area with its content, pulled by its empty inside': { x: -80, y: 40 } };
for (const [name, objects] of Object.entries(cases)) test(`Alt copies ${name} and leaves the original, undone in one step`, async ({ page }) => {
  await registerByApi(page, 'Anne Copie');
  const { board, canvas } = await boardWith(page, objects);
  await drag(page, canvas, grips[name] ?? { x: -280, y: -88 }, 340, 150, ['Alt']);
  const copies = await expectCopies(page, board, objects, 340, 150);
  if (objects[0].groupId) expect(new Set(copies.map(copy => copy.groupId)).size).toBe(1);
  if (objects[0].type === 'frame') {
    expect(copies.find(({ type }) => type === 'sticky').frameParentId).toBe(copies.find(({ type }) => type === 'frame').id);
  }
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(objects.length);
});

test('Alt copies a note out of its area, two linked notes with their link, and an empty area with Shift', async ({ page }) => {
  await registerByApi(page, 'Anne Zones');
  const inside = note('Dedans', -300, -100, { frameParentId: area.id });
  const { board, canvas } = await boardWith(page, [area, inside]);
  await drag(page, canvas, { x: -280, y: -88 }, 400, 40, ['Alt']);
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(3);
  const copy = (await scene(page, board)).objects.find(object => object.type === 'sticky' && object.id !== inside.id);
  expect(copy).toMatchObject({ x: 100, y: -60 });
  expect(copy.frameParentId ?? null).toBeNull();
  await drag(page, canvas, { x: -80, y: 40 }, 340, 200, ['Alt', 'Shift']);
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(4);
  expect((await scene(page, board)).objects.filter(({ type }) => type === 'frame').map(({ x, y }) => [x, y])).toEqual([[-320, -160], [20, 40]]);
});

test('the link between two chosen notes follows their copy', async ({ page }) => {
  await registerByApi(page, 'Anne Liaison');
  const link = { id: randomUUID(), type: 'connector', x: -240, y: -50, w: 200, h: 100, fromId: first.id, toId: second.id };
  const { board, canvas } = await boardWith(page, [first, second, link]);
  await canvas.press('Control+a');
  await drag(page, canvas, { x: -280, y: -88 }, 340, 150, ['Alt']);
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(6);
  const copies = (await scene(page, board)).objects.slice(3);
  const joined = copies.find(({ type }) => type === 'connector');
  expect(copies.filter(({ type }) => type === 'sticky').map(({ id }) => id).sort()).toEqual([joined.fromId, joined.toId].sort());
});

test('Shift and a click inside an area add it to the selection', async ({ page }) => {
  await registerByApi(page, 'Anne Ajout');
  const beside = note('À côté', 100, -100);
  const { board, canvas } = await boardWith(page, [area, beside]);
  await page.mouse.click(...Object.values(await screenPoint(canvas, { x: 120, y: -88 })));
  await page.keyboard.down('Shift');
  await page.mouse.click(...Object.values(await screenPoint(canvas, { x: -100, y: 0 })));
  await page.keyboard.up('Shift');
  await expect(page.getByRole('button', { name: 'Ranger la sélection', exact: true })).toBeVisible();
  await canvas.press('Delete');
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(0);
});

test('Shift keeps the proportions of a note, pressed before or during the pull', async ({ page }) => {
  await registerByApi(page, 'Anne Maj');
  const wide = note('Large', -200, -100, { w: 200, h: 100 });
  const { board, canvas } = await boardWith(page, [wide]);
  await page.mouse.click(...Object.values(await screenPoint(canvas, { x: -180, y: -88 })));
  await drag(page, canvas, { x: 0, y: 0 }, 100, 0, ['Shift']);
  await expect.poll(async () => (await saved(page, board, wide.id)).w).toBeGreaterThan(220);
  const { w, h } = await saved(page, board, wide.id);
  expect(w / h).toBeCloseTo(2, 3);
  const start = await screenPoint(canvas, { x: -200 + w, y: -100 + h });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y);
  await page.keyboard.down('Shift');
  await page.mouse.move(start.x + 90, start.y, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await saved(page, board, wide.id)).w).toBeGreaterThan(w + 20);
  const last = await saved(page, board, wide.id);
  expect(last.w / last.h).toBeCloseTo(2, 3);
});

for (const type of ['card', 'table', 'frame', 'rect']) test(`Shift keeps the proportions of a ${type}`, async ({ page }) => {
  await registerByApi(page, 'Anne Proportions');
  const object = { id: randomUUID(), type, x: -200, y: -100, w: 200, h: 100, text: type === 'table' ? 'A\tB' : 'Texte' };
  const { board, canvas } = await boardWith(page, [object]);
  await page.mouse.click(...Object.values(await screenPoint(canvas, { x: -160, y: -80 })));
  await drag(page, canvas, { x: 0, y: 0 }, 100, 0, ['Shift']);
  await expect.poll(async () => (await saved(page, board, object.id)).w).toBeGreaterThan(220);
  const { w, h } = await saved(page, board, object.id);
  expect(w / h).toBeCloseTo(2, 2);
});

test('zooming keeps the selection in place', async ({ page }) => {
  await registerByApi(page, 'Anne Zoom');
  const corner = note('Coin', 400, -300);
  const { board, canvas } = await boardWith(page, [corner]);
  const middle = await screenPoint(canvas, { x: 460, y: -250 });
  await page.mouse.click(middle.x, middle.y);
  for (let step = 0; step < 3; step++) await canvas.press('+');
  await expect(page.getByRole('button', { name: 'Niveau de zoom : 173%', exact: true })).toBeVisible();
  await page.evaluate(() => new Promise(painted => requestAnimationFrame(() => requestAnimationFrame(painted))));
  // À 173 %, la note tirée depuis son milieu s’y trouve encore.
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.keyboard.down('Control');
  await page.mouse.move(middle.x - 173, middle.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(async () => Math.round((await saved(page, board, corner.id)).x)).toBe(300);
});

/** Couleur peinte en `at` : elle change quand la vue défile sous un objet immobile. */
const pixel = (canvas, at) => canvas.evaluate((surface, { x, y }) => {
  const ratio = surface.width / surface.clientWidth;
  return Array.from(surface.getContext('2d').getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1).data).join();
}, at);

test('a note held at the edge takes the view along', async ({ page }) => {
  await registerByApi(page, 'Anne Bord');
  const [pulled, witness] = [note('Loin', -60, -50), note('Témoin', -300, 100, { fill: '#e5f57e' })];
  const { board, canvas } = await boardWith(page, [pulled, witness]);
  const box = await canvas.boundingBox();
  const spot = { x: box.width / 2 - 290, y: box.height / 2 + 110 };
  const before = await pixel(canvas, spot);
  const start = await screenPoint(canvas, { x: 0, y: 0 });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 10, start.y, { steps: 5 });
  await expect.poll(() => pixel(canvas, spot)).not.toBe(before);
  await page.mouse.up();
  await expect.poll(async () => (await saved(page, board, pulled.id)).x).toBeGreaterThan(box.width / 2 - 60);
});

test('a note taken near the edge does not move the view', async ({ page }) => {
  await registerByApi(page, 'Anne Près');
  const near = note('Près', 540, -50);
  const { board, canvas } = await boardWith(page, [near]);
  const box = await canvas.boundingBox();
  const start = { x: box.x + box.width - 25, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.keyboard.down('Control');
  await page.mouse.move(start.x, start.y + 100, { steps: 4 });
  // Plus long que le délai avant le défilement : trente images peintes.
  await page.evaluate(() => new Promise(done => { let left = 30; const next = () => left-- ? requestAnimationFrame(next) : done(); next(); }));
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(async () => { const { x, y } = await saved(page, board, near.id); return [x, y]; }).toEqual([540, 50]);
});

test('a copy interrupted by someone else says so and creates nothing', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Interrompue');
  const source = note('Source', -300, -100);
  const { board, canvas } = await boardWith(page, [source]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 }, storageState: await page.context().storageState() });
  try {
    const other = await context.newPage();
    await other.goto(`/?board=${board}`);
    await expect(other.locator('#connection-status')).toHaveText('En direct');
    const start = await screenPoint(canvas, { x: -280, y: -88 });
    await page.keyboard.down('Alt');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 200, start.y + 100, { steps: 4 });
    await drag(other, other.getByTestId('board-canvas'), { x: -280, y: -88 }, 0, 60, ['Control']);
    await expect(page.getByText('Le tableau a changé pendant le geste. Recommencez la copie.', { exact: true })).toBeVisible();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    expect((await scene(page, board)).objects).toHaveLength(1);
  } finally { await context.close(); }
});
