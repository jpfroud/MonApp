// Un objet retiré puis remis par l’historique garde ses autres étapes : les annuler ou les rétablir ne sont pas refusés.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 } });

async function boardWith(page, objects) {
  await registerByApi(page, 'Anne Retour');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Retours', objects } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { board: board.id, center: [box.x + box.width / 2, box.y + box.height / 2], objects: async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects };
}

const press = async (page, keys, ready = undoReady) => { await ready(page); await page.keyboard.press(keys); };

/** Annuler jusqu’au tableau vide, puis rétablir : le texte écrit revient. */
async function writtenAgain(page, objects) {
  const texts = async () => (await objects()).map(({ text = '' }) => text);
  await expect.poll(texts).toEqual(['Première idée']);
  await press(page, 'Control+z');
  await expect.poll(texts).toEqual(['']);
  await press(page, 'Control+z');
  await expect.poll(texts).toEqual([]);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(texts).toEqual(['']);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(texts).toEqual(['Première idée']);
}

test('un post-it écrit en gras, annulé jusqu’au tableau vide puis rétabli, retrouve son texte', async ({ page }) => {
  const { center, objects } = await boardWith(page, []);
  await page.mouse.dblclick(...center);
  await page.keyboard.insertText('Première idée');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await writtenAgain(page, objects);
});

for (const bold of [false, true]) test(`une forme écrite${bold ? ' en gras' : ''}, annulée puis rétablie, retrouve son texte`, async ({ page }) => {
  const { center, objects } = await boardWith(page, []);
  await page.mouse.move(...center);
  await page.keyboard.press('Control+Alt+o');
  await expect.poll(async () => (await objects()).length).toBe(1);
  await page.mouse.dblclick(...center);
  await page.keyboard.insertText('Première idée');
  if (bold) { await page.keyboard.press('Control+a'); await page.keyboard.press('Control+b'); }
  await page.keyboard.press('Escape');
  await writtenAgain(page, objects);
});

for (const [name, object, change] of [
  ['un texte rétréci', { type: 'text', w: 220, h: 36, text: 'Ici, un texte' }, page => page.getByRole('button', { name: 'Réduire la taille du texte', exact: true }).click()],
  ['deux post-it déplacés', { type: 'sticky', w: 160, h: 160, text: 'Ici' }, async (page, [x, y]) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 140, y + 91, { steps: 5 });
    await page.mouse.up();
  }],
  ['deux post-it verrouillés puis libérés', { type: 'sticky', w: 160, h: 160, text: 'Ici' }, async page => {
    await page.keyboard.press('Control+Shift+l');
    await undoReady(page);
    await page.keyboard.press('Control+Shift+l');
  }],
]) test(`${name}, puis supprimés, reviennent et tout s’annule encore`, async ({ page }) => {
  const { center, objects } = await boardWith(page, (name.startsWith('deux') ? [0, 200.3] : [0]).map(dx => ({ id: randomUUID(), ...object, x: -80.25 + dx, y: -40.5 })));
  const state = async () => (await objects()).map(({ x, y, w, h, fontSize = 23, locked = false }) => [x, y, w, h, fontSize, locked]).sort(([a], [b]) => a - b);
  const start = await state();
  await page.mouse.click(...center);
  await page.keyboard.press('Control+a');
  await change(page, center);
  await undoReady(page);
  await page.waitForTimeout(400);
  const changed = await state();
  await page.keyboard.press('Delete');
  await expect.poll(state).toEqual([]);
  await press(page, 'Control+z');
  await expect.poll(state).toEqual(changed);
  for (let left = name.includes('verrouillés') ? 2 : 1; left > 0; left--) { await press(page, 'Control+z'); await page.waitForTimeout(300); }
  await expect.poll(state).toEqual(start);
});

test('un post-it changé en forme, supprimé puis remis, redevient un post-it', async ({ page }) => {
  const { center, objects } = await boardWith(page, [{ id: randomUUID(), type: 'sticky', x: -80.25, y: -40.5, w: 160, h: 160, text: 'Ici' }]);
  const types = async () => (await objects()).map(({ type }) => type);
  await page.mouse.click(...center);
  await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click();
  await expect.poll(types).toEqual(['rect']);
  await undoReady(page);
  await page.keyboard.press('Delete');
  await expect.poll(types).toEqual([]);
  await press(page, 'Control+z');
  await expect.poll(types).toEqual(['rect']);
  await press(page, 'Control+z');
  await expect.poll(types).toEqual(['sticky']);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(types).toEqual(['rect']);
});

test('un post-it créé puis changé en forme se refait après avoir tout annulé', async ({ page }) => {
  const { center, objects } = await boardWith(page, []);
  const types = async () => (await objects()).map(({ type }) => type);
  await page.mouse.move(...center);
  await page.keyboard.press('Control+Alt+n');
  await expect.poll(types).toEqual(['sticky']);
  await undoReady(page);
  await page.keyboard.press('Escape');
  await page.mouse.click(...center);
  await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click();
  await expect.poll(types).toEqual(['rect']);
  for (const expected of [['sticky'], []]) { await press(page, 'Control+z'); await expect.poll(types).toEqual(expected); }
  for (const expected of [['sticky'], ['rect']]) { await press(page, 'Control+Shift+z', redoReady); await expect.poll(types).toEqual(expected); }
});

test('un lien collé puis agrandi se refait après avoir tout annulé', async ({ page }) => {
  const { center, objects } = await boardWith(page, []);
  const widths = async () => (await objects()).map(({ w }) => Math.round(w));
  await page.mouse.move(...center);
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'https://exemple.test/chemin');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    document.body.dispatchEvent(event);
  });
  await expect.poll(async () => (await widths()).length).toBe(1);
  const [start] = await widths();
  await undoReady(page);
  await page.keyboard.press('Control+Alt+Shift+Equal');
  await expect.poll(async () => (await widths())[0]).toBeGreaterThan(start);
  const [wide] = await widths();
  for (const expected of [[start], []]) { await press(page, 'Control+z'); await expect.poll(widths).toEqual(expected); }
  for (const expected of [[start], [wide]]) { await press(page, 'Control+Shift+z', redoReady); await expect.poll(widths).toEqual(expected); }
});

test('plusieurs verrous posés, un seul levé : tout s’annule, puis se refait', async ({ page }) => {
  const { center, objects } = await boardWith(page, [0, 200.3].map(dx => ({ id: randomUUID(), type: 'sticky', x: -80.25 + dx, y: -40.5, w: 160, h: 160, text: 'Ici' })));
  const locks = async () => (await objects()).sort((a, b) => a.x - b.x).map(({ locked = false }) => locked);
  await page.mouse.click(...center);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(locks).toEqual([true, true]);
  await undoReady(page);
  await page.keyboard.press('Escape');
  await page.mouse.click(...center);
  await page.keyboard.press('Control+Shift+l');
  await expect.poll(locks).toEqual([false, true]);
  await press(page, 'Control+z');
  await expect.poll(locks).toEqual([true, true]);
  await press(page, 'Control+z');
  await expect.poll(locks).toEqual([false, false]);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(locks).toEqual([true, true]);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(locks).toEqual([false, true]);
});

test('deux post-it en gras, puis leur zone, supprimés à la suite : tout revient avec sa mise en forme', async ({ page }) => {
  const area = randomUUID();
  const { center, objects, board } = await boardWith(page, [{ id: area, type: 'frame', x: -300.4, y: -200.2, w: 600, h: 400, text: 'Zone' },
    ...[-160.3, 40.6].map((x, at) => ({ id: randomUUID(), type: 'sticky', x, y: -60.1, w: 120, h: 120, text: `Note ${at}`, frameParentId: area }))]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Cell-Formats': '1', 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1' };
  const formats = async () => { const archive = await (await page.request.get(`/api/boards/${board}/native-archive`, { headers })).json(); return ((archive.scene ?? archive).textFormats ?? []).length; };
  const state = async () => (await objects()).map(({ id, type, text, frameParentId = null }) => [id, type, text, frameParentId]).sort();
  const [x, y] = center;
  for (const dx of [-100, 100]) {
    await page.mouse.dblclick(x + dx, y);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+b');
    await page.keyboard.press('Escape');
    await undoReady(page);
    await page.waitForTimeout(400);
  }
  await page.keyboard.press('Escape');
  const start = await state();
  expect(await formats()).toBe(2);
  await page.mouse.click(x - 100, y);
  await page.keyboard.down('Shift');
  await page.mouse.click(x + 100, y);
  await page.keyboard.up('Shift');
  await press(page, 'Delete');
  await expect.poll(async () => (await state()).length).toBe(1);
  await undoReady(page);
  await page.mouse.click(x - 290, y + 190);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await state()).length).toBe(0);
  await press(page, 'Control+z');
  await expect.poll(async () => (await state()).length).toBe(1);
  await press(page, 'Control+z');
  await expect.poll(state).toEqual(start);
  expect(await formats()).toBe(2);
});

test('un texte tourné, déplacé puis ajusté à son contenu, revient à sa place', async ({ page }) => {
  // Une hauteur venue d’ailleurs, avec d’autres polices, ne convient pas toujours : le premier changement de texte la refait.
  const { center: [x, y], objects } = await boardWith(page, [{ id: randomUUID(), type: 'text', x: -110.3, y: -80.7, w: 220, h: 160, text: 'Un texte', rotation: 30, rotationActive: true }]);
  const place = async () => { const [object] = await objects(); return [object.x, object.y, object.h]; };
  await page.mouse.move(x, y - 35);
  await page.mouse.down();
  await page.mouse.move(x + 180, y + 55, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await place())[0]).toBeGreaterThan(0);
  await undoReady(page);
  await page.getByRole('button', { name: 'Gras', exact: true }).click();
  await expect.poll(async () => (await place())[2]).toBeLessThan(100);
  const moved = await place();
  await press(page, 'Control+z');
  await page.waitForTimeout(500);
  await press(page, 'Control+z');
  // Le texte garde sa nouvelle hauteur, et son bord d’avant le déplacement.
  await expect.poll(async () => (await place())[0]).toBeLessThan(-60);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(async () => (await place()).map(Math.round)).toEqual(moved.map(Math.round));
});

test('la copie d’un post-it en gras, changée en forme, se refait après avoir tout annulé', async ({ page }) => {
  const { center, objects } = await boardWith(page, [{ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text: 'Ici' }]);
  const looks = async () => (await objects()).map(({ type, shape = '', figure = '' }) => [type, figure || shape].join(' ').trim()).sort();
  await page.mouse.dblclick(...center);
  await expect(page.getByTestId('canvas-text-editor').or(page.locator('[contenteditable="true"]')).first()).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await looks()).length).toBe(2);
  const [note] = await looks();
  const start = await objects();
  await undoReady(page);
  await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Losange', exact: true }).click();
  await expect.poll(async () => new Set(await looks()).size).toBe(2);
  const changed = await looks();
  for (const expected of [[note, note], [note]]) { await press(page, 'Control+z'); await expect.poll(looks).toEqual(expected); }
  for (const expected of [[note, note], changed]) { await press(page, 'Control+Shift+z', redoReady); await expect.poll(looks).toEqual(expected); }
  // La copie revient sous un autre identifiant : c’est ce qui faisait refuser son changement de type.
  expect((await objects()).filter(({ id }) => start.some(before => before.id === id))).toHaveLength(1);
  // La suite s’annule et se refait encore.
  await press(page, 'Control+z');
  await expect.poll(looks).toEqual([note, note]);
  await press(page, 'Control+Shift+z', redoReady);
  await expect.poll(looks).toEqual(changed);
});

test('une copie en gras, puis un post-it écrit : tout annuler, tout rétablir, le texte du post-it revient', async ({ page }) => {
  const { center, objects } = await boardWith(page, [{ id: randomUUID(), type: 'sticky', x: -380.25, y: -40.5, w: 160, h: 160, text: 'Modèle' }]);
  const texts = async () => (await objects()).map(({ text = '' }) => text).sort();
  await page.mouse.dblclick(center[0] - 300, center[1] + 40);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+d');
  await expect.poll(texts).toEqual(['Modèle', 'Modèle']);
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(center[0] + 300, center[1] + 200);
  await page.keyboard.insertText('Écrit ensuite');
  await page.keyboard.press('Escape');
  const all = ['Modèle', 'Modèle', 'Écrit ensuite'].sort();
  await expect.poll(texts).toEqual(all);
  const steps = [['', 'Modèle', 'Modèle'], ['Modèle', 'Modèle'], ['Modèle']];
  for (const step of steps) { await press(page, 'Control+z'); await expect.poll(texts).toEqual(step); }
  for (const step of [steps[1], steps[0], all]) { await press(page, 'Control+Shift+z', redoReady); await expect.poll(texts).toEqual(step); }
});
