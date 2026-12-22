import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });

const note = (text, x, y, extra = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 100, ...extra });
/** Trois notes posées de travers : aucun trait d’espacement ne passe entre elles. */
const scattered = () => [note('Haut', -300, -200), note('Droite', 60, -130), note('Bas', -170, 60)];
/** Un point du cadre de la sélection où rien n’est posé. */
const empty = { x: -60, y: -40 };

async function boardWith(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Vide de la sélection', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return { board: board.id, canvas: page.getByTestId('board-canvas') };
}

const scene = async (page, board) => (await page.request.get(`/api/boards/${board}`)).json();
const places = objects => objects.map(({ x, y }) => [x, y]);
async function expectPlaces(page, board, objects) {
  await expect.poll(async () => {
    const saved = new Map((await scene(page, board)).objects.map(object => [object.id, object]));
    return places(objects.map(({ id }) => saved.get(id)));
  }).toEqual(places(objects));
}
const moved = (objects, dx, dy) => objects.map(object => ({ ...object, x: object.x + dx, y: object.y + dy }));

async function screenPoint(canvas, { x, y }) {
  const surface = await canvas.boundingBox();
  return { x: surface.x + surface.width / 2 + x, y: surface.y + surface.height / 2 + y };
}

/** Tire de `from` ; Ctrl, tenu pendant le geste, écarte l’accrochage pour des positions exactes. */
async function pull(page, canvas, from, dx, dy) {
  const start = await screenPoint(canvas, from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.keyboard.down('Control');
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
}

async function choose(page, canvas, ...objects) {
  for (const [index, { x, y }] of objects.entries()) {
    const point = await screenPoint(canvas, { x: x + 60, y: y + 12 });
    if (index) await page.keyboard.down('Shift');
    await page.mouse.click(point.x, point.y);
    if (index) await page.keyboard.up('Shift');
  }
}

/** Bouton de la barre flottante, présent tant que plusieurs objets sont choisis. */
const several = page => page.getByRole('button', { name: 'Aligner la sélection', exact: true });

test('pulling the empty space inside a selection moves it whole, undone in one step', async ({ page }) => {
  await registerByApi(page, 'Anne Vide');
  const notes = scattered();
  const { board, canvas } = await boardWith(page, notes);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  await pull(page, canvas, empty, 90, 70);
  await expectPlaces(page, board, moved(notes, 90, 70));
  // La sélection tient : le même vide se tire encore.
  await pull(page, canvas, { x: empty.x + 90, y: empty.y + 70 }, -40, 0);
  await expectPlaces(page, board, moved(notes, 50, 70));
  for (const expected of [moved(notes, 90, 70), notes]) {
    await undoReady(page);
    await canvas.press('Control+z');
    await expectPlaces(page, board, expected);
  }
});

test('a plain click there still clears the selection, and Shift still adds to it', async ({ page }) => {
  await registerByApi(page, 'Anne Clic');
  const notes = scattered();
  const between = note('Entre', -80, -20);
  const { board, canvas } = await boardWith(page, [...notes, between]);
  await choose(page, canvas, ...notes);
  await expect(several(page)).toBeVisible();
  const point = await screenPoint(canvas, { x: -110, y: -60 });
  await page.mouse.click(point.x, point.y);
  await expect(several(page)).toHaveCount(0);

  await choose(page, canvas, ...notes);
  await page.keyboard.down('Shift');
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 160, point.y + 150, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expectPlaces(page, board, [...notes, between]);
  // L’objet encadré a rejoint la sélection : il part avec les autres.
  await pull(page, canvas, { x: -110, y: -60 }, 30, 40);
  await expectPlaces(page, board, moved([...notes, between], 30, 40));
});

test('a group moves by its empty space, a locked note stays where it is', async ({ page }) => {
  await registerByApi(page, 'Anne Groupe');
  const groupId = randomUUID();
  const group = [note('Un', -300, -200, { groupId }), note('Deux', -20, -60, { groupId })];
  const [free, locked] = [note('Libre', -300, 120), note('Verrouillée', 0, 240, { locked: true })];
  const { board, canvas } = await boardWith(page, [...group, free, locked]);
  await choose(page, canvas, group[0]);
  await pull(page, canvas, { x: -90, y: -120 }, 80, 20);
  await expectPlaces(page, board, [...moved(group, 80, 20), free, locked]);

  await choose(page, canvas, free, locked);
  await pull(page, canvas, { x: -90, y: 230 }, 40, 30);
  await expectPlaces(page, board, [...moved(group, 80, 20), ...moved([free], 40, 30), locked]);
});

test('the selection comes before the area placed under it', async ({ page }) => {
  await registerByApi(page, 'Anne Dessus');
  const area = { id: randomUUID(), type: 'frame', text: 'Zone', x: -400, y: -260, w: 800, h: 520 };
  const notes = scattered().map(object => ({ ...object, frameParentId: area.id }));
  const { board, canvas } = await boardWith(page, [area, ...notes]);
  await choose(page, canvas, ...notes);
  await pull(page, canvas, empty, 40, 30);
  await expectPlaces(page, board, [area, ...moved(notes, 40, 30)]);
  // Un simple clic dans le vide revient à la zone, comme avant.
  const point = await screenPoint(canvas, empty);
  await page.mouse.click(point.x, point.y);
  await expect(several(page)).toHaveCount(0);
  await pull(page, canvas, { x: 330, y: 200 }, -20, 0);
  await expectPlaces(page, board, moved([area, ...moved(notes, 40, 30)], -20, 0));
});

test('a shape that carries the selection stays in place, and a click still takes it', async ({ page }) => {
  await registerByApi(page, 'Anne Fond');
  const carrier = { id: randomUUID(), type: 'rect', text: '', x: -400, y: -260, w: 800, h: 520 };
  const notes = scattered();
  const { board, canvas } = await boardWith(page, [carrier, ...notes]);
  await choose(page, canvas, ...notes);
  await pull(page, canvas, empty, 40, 30);
  await expectPlaces(page, board, [carrier, ...moved(notes, 40, 30)]);
  const point = await screenPoint(canvas, empty);
  await page.mouse.click(point.x, point.y);
  await expect(several(page)).toHaveCount(0);
  await pull(page, canvas, empty, -20, 0);
  await expectPlaces(page, board, [...moved([carrier], -20, 0), ...moved(notes, 40, 30)]);
});

test('Alt pulls copies out of the empty space and leaves the originals', async ({ page }) => {
  await registerByApi(page, 'Anne Copie');
  const notes = scattered();
  const { board, canvas } = await boardWith(page, notes);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  const start = await screenPoint(canvas, empty);
  await page.keyboard.down('Alt');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 200, start.y + 150, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await scene(page, board)).objects.map(({ text }) => text).sort()).toEqual(['Bas', 'Bas', 'Droite', 'Droite', 'Haut', 'Haut']);
  await expectPlaces(page, board, notes);
});

test('a finger moves the selection by its empty space, a tap clears it', async ({ page }) => {
  await registerByApi(page, 'Anne Pouce');
  const notes = scattered();
  const { board, canvas } = await boardWith(page, notes);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  await canvas.evaluate(surface => {
    Object.defineProperty(surface, 'setPointerCapture', { configurable: true, value: () => {} });
    window.finger = (name, x, y) => surface.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerType: 'touch',
      pointerId: 41, isPrimary: true, button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
  });
  const finger = (...event) => page.evaluate(values => { window.finger(...values); }, event);
  const start = await screenPoint(canvas, empty);
  await finger('pointerdown', start.x, start.y);
  await finger('pointermove', start.x + 60, start.y + 45);
  await finger('pointerup', start.x + 60, start.y + 45);
  await expect.poll(async () => {
    const saved = new Map((await scene(page, board)).objects.map(object => [object.id, object]));
    return new Set(notes.map(({ id, x, y }) => `${saved.get(id).x - x},${saved.get(id).y - y}`)).size === 1 && saved.get(notes[0].id).x !== notes[0].x;
  }).toBe(true);
  await expect(several(page)).toBeVisible();
  await finger('pointerdown', start.x + 60, start.y + 45);
  await finger('pointerup', start.x + 60, start.y + 45);
  await expect(several(page)).toHaveCount(0);
});
