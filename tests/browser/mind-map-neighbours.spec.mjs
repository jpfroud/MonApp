// Cartes mentales : voisins écartés par un nœud étiré, ajouts au même instant et étape masquée ; verrou d’une sélection mêlée.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { grantByApi, openAtStartView, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 } });
test.beforeEach(({ page }) => withoutGuides(page));
const button = (where, name) => where.getByRole('button', { name, exact: true });
const node = (text, x, y, parent = null, more) => ({ id: randomUUID(), type: 'rect', x, y, w: 176, h: 56, text, mindMapParentId: parent?.id ?? null, fill: '#ffffff', ...more });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const at = async (view, x, y) => {
  const box = await view.getByTestId('board-canvas').boundingBox();
  return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
};

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Carte');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Voisins', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const all = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  return { id, all, read: async key => (await all()).find(object => object.id === key) };
}
/** Une éditrice qui n’anime pas, sur le même tableau. */
async function editorOf(page, browser, baseURL, id) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 } });
  const editor = await context.newPage();
  await withoutGuides(editor);
  await grantByApi(page, id, await registerByApi(editor, 'Lou Éditrice'), 'editor');
  await openAtStartView(editor, id, { x: 0, y: 0, zoom: 1 }, page);
  return { editor, close: () => context.close() };
}
/** Une branche dont deux nœuds sont sous une étape masquée. */
async function coveredMap(page) {
  const root = node('Centre', -440, -28), middle = node('Milieu', -210, -28, root);
  const zone = { id: randomUUID(), type: 'frame', text: 'Réponses', x: 0, y: -130, w: 300, h: 260 };
  const hidden = [node('Feuille', 30, -90, middle, { frameParentId: zone.id }), node('Seconde', 30, 20, middle, { frameParentId: zone.id })];
  const board = await openBoard(page, [root, middle, zone, ...hidden]);
  const plan = await planBoard(page, board.id, [zone]);
  await plan.cover('hide', zone);
  return { ...board, root, middle, zone, hidden };
}

test('un nœud étiré sur ses enfants les écarte, et tout s’annule ensemble', async ({ page }) => {
  const root = node('Centre', -300, -28), child = node('Suite', -80, -28, root);
  const { all, read } = await openBoard(page, [root, child]);
  const start = await all();
  await page.mouse.click(...await at(page, -210, 0));
  await page.mouse.move(...await at(page, -120, 32));
  await page.mouse.down();
  await page.mouse.move(...await at(page, 60, 90), { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await read(root.id)).w).toBeGreaterThan(300);
  await expect.poll(async () => overlap(await read(root.id), await read(child.id))).toBe(false);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(all).toEqual(start);
});

test('deux nœuds ajoutés au même instant ne se recouvrent pas', async ({ page, browser, baseURL }) => {
  const root = node('Centre', -200, -28);
  const { id, all } = await openBoard(page, [root]);
  const { editor, close } = await editorOf(page, browser, baseURL, id);
  try {
    for (const view of [page, editor]) await view.mouse.click(...await at(view, -110, 0));
    // Rien de ce que l’une envoie n’arrive à l’autre avant qu’elle ait ajouté le sien.
    await Promise.all([page, editor].map(view => view.keyboard.press('Tab')));
    await expect.poll(async () => (await all()).length).toBe(3);
    await expect.poll(async () => { const [first, second] = (await all()).filter(object => object.mindMapParentId); return overlap(first, second); }).toBe(false);
  } finally { await close(); }
});

test('avec une étape masquée, un nœud allongé puis quitté par Tab grandit autour de son texte', async ({ page, browser, baseURL }) => {
  const root = node('Centre', -440, -28), child = node('Suite', -210, -28, root);
  const zone = { id: randomUUID(), type: 'frame', text: 'Réponses', x: 250, y: 100, w: 200, h: 200 };
  const { id, all, read } = await openBoard(page, [root, child, zone]);
  const plan = await planBoard(page, id, [zone]);
  await plan.cover('hide', zone);
  const { editor, close } = await editorOf(page, browser, baseURL, id);
  try {
    const long = 'Un titre bien plus long que prévu, qui doit tenir tout entier dans son nœud, sur autant de lignes qu’il en faut, sans rien laisser dépasser';
    await editor.mouse.dblclick(...await at(editor, -350, 0));
    await editor.keyboard.press('ControlOrMeta+a');
    await editor.keyboard.insertText(long);
    await editor.keyboard.press('Tab');
    await expect.poll(async () => (await all()).length).toBe(4);
    await editor.keyboard.press('Escape');
    await expect.poll(async () => (await read(root.id)).text).toBe(long);
    await expect.poll(async () => { const { w, h } = await read(root.id); return w * h; }).toBeGreaterThan(176 * 56 * 1.5);
    await expect(editor.getByText('Attendez la fin de la synchronisation', { exact: false })).toHaveCount(0);
    const nodes = (await all()).filter(({ type }) => type === 'rect');
    for (const other of nodes) if (other.id !== root.id) expect(overlap(await read(root.id), other)).toBe(false);
  } finally { await close(); }
});

test('un nœud ajouté près d’une étape masquée naît à découvert et reçoit la frappe', async ({ page, browser, baseURL }) => {
  const { id, all, read, middle, zone } = await coveredMap(page);
  const { editor, close } = await editorOf(page, browser, baseURL, id);
  try {
    await editor.mouse.click(...await at(editor, -130, 0));
    await editor.keyboard.press('Tab');
    await editor.keyboard.insertText('neuf');
    await editor.keyboard.press('Escape');
    await expect.poll(async () => (await all()).map(({ text }) => text)).toContain('neuf');
    expect((await read(middle.id)).text).toBe('Milieu');
    expect(overlap((await all()).find(({ text }) => text === 'neuf'), zone)).toBe(false);
  } finally { await close(); }
});

test('ranger une carte dont une partie est masquée ne bouge pas la moitié visible', async ({ page, browser, baseURL }) => {
  const { id, all } = await coveredMap(page);
  const { editor, close } = await editorOf(page, browser, baseURL, id);
  try {
    const start = await all();
    await editor.mouse.click(...await at(editor, -350, 0));
    await editor.getByRole('button', { name: /Disposition/u }).first().click();
    await editor.getByRole('menuitemradio', { name: /[Vv]erticale/u }).or(editor.getByRole('button', { name: /[Vv]erticale/u })).first().click();
    await editor.waitForTimeout(1500);
    expect(await all()).toEqual(start);
  } finally { await close(); }
});

test('« Tout membre peut déverrouiller » verrouille toute une sélection mêlée', async ({ page }) => {
  const notes = [0, 1, 2].map(rank => ({ id: randomUUID(), type: 'sticky', text: `note ${rank}`, x: -250 + rank * 160, y: -60, w: 120, h: 120, ...(rank === 2 && { locked: true }) }));
  const { all } = await openBoard(page, notes);
  const locks = async () => (await all()).map(({ locked }) => Boolean(locked));
  await page.mouse.click(...await at(page, 0, 250));
  await page.keyboard.press('Control+Shift+a');
  await button(page, 'Options de verrouillage').click();
  await page.getByRole('menuitemradio', { name: /Tout membre peut déverrouiller/u }).or(page.getByRole('menuitem', { name: /Tout membre peut déverrouiller/u })).or(page.getByRole('radio', { name: /Tout membre peut déverrouiller/u })).first().click();
  await expect.poll(locks).toEqual([true, true, true]);
  await page.waitForTimeout(600);
  expect(await locks()).toEqual([true, true, true]);
});

test('un nœud visible ne sort pas d’une étape masquée les nœuds qu’elle cache', async ({ page, browser, baseURL }) => {
  const { id, all } = await coveredMap(page);
  const { editor, close } = await editorOf(page, browser, baseURL, id);
  try {
    const start = await all();
    await editor.mouse.move(...await at(editor, -130, 0));
    await editor.mouse.down();
    await editor.mouse.move(...await at(editor, -130, -240), { steps: 6 });
    await editor.mouse.up();
    await editor.waitForTimeout(1500);
    expect(await all()).toEqual(start);
  } finally { await close(); }
});
