import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, slowReceipts, undoReady } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });

const make = (type, text, x, y, w, h, extra = {}) => ({ id: randomUUID(), type, ...(text && { text }), x, y, w, h, ...extra });

async function boardWith(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Échelle de la sélection', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  return board.id;
}

async function openBoard(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return page.getByTestId('board-canvas');
}

/** Bouton de la barre flottante, présent tant que plusieurs objets sont choisis. */
const several = page => page.getByRole('button', { name: 'Filtrer par type', exact: true });
/** Un appui de Ctrl+Alt+Maj et plus. */
const keyStep = 1.1;
const near = value => Number(value.toFixed(3));
/** Ce qui suit l’échelle : la place, la lettre d’un texte, le tracé d’un trait. */
const scaling = ({ type, x, y, w, h, fontSize, points, frameParentId }) => ({ x: near(x), y: near(y), w: near(w), h: near(h),
  ...(type === 'text' && { fontSize: near(fontSize ?? 23) }),
  ...(points && { points: points.map(point => [near(point.x), near(point.y)]) }), parent: frameParentId ?? null });
/** Agrandit autour de (`x`, `y`), le coin qui reste en place. */
const scaledFrom = (x, y, scale) => object => ({ ...object, x: x + (object.x - x) * scale, y: y + (object.y - y) * scale, w: object.w * scale, h: object.h * scale,
  ...(object.type === 'text' && { fontSize: (object.fontSize ?? 23) * scale }),
  ...(object.points && { points: object.points.map(point => ({ x: point.x * scale, y: point.y * scale })) }) });

async function expectObjects(page, board, objects) {
  await expect.poll(async () => {
    const snapshot = await (await page.request.get(`/api/boards/${board}`)).json();
    const saved = new Map(snapshot.objects.map(object => [object.id, object]));
    return objects.map(({ id }) => scaling(saved.get(id)));
  }).toEqual(objects.map(scaling));
}

async function corner(canvas, { x, y }) {
  const surface = await canvas.boundingBox();
  return { x: surface.x + surface.width / 2 + x, y: surface.y + surface.height / 2 + y };
}

/** Tire le coin bas droit d’un cadre dont `x` et `y` sont ce coin. */
async function pullCorner(page, canvas, at, dx, dy) {
  const grip = await corner(canvas, { x: at.x + 5, y: at.y + 5 });
  await page.mouse.move(grip.x, grip.y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(grip.x + dx, grip.y + dy, { steps: 4 });
  await page.mouse.up();
}

test('notes, shapes, texts, drawings and lines scale together as one drawing, undone in one step', async ({ page }) => {
  await registerByApi(page, 'Anne Mélange');
  const note = make('sticky', 'Post-it', -300, -200, 120, 100);
  const shape = make('rect', 'Forme', -100, -180, 160, 90);
  const turned = make('rect', 'Penchée', -260, -40, 80, 40, { shape: 'rectangle', rotation: 30, rotationActive: true });
  const title = make('text', 'Titre', -100, -60, 100, 28, { fontSize: 20 });
  const plain = make('text', 'Paragraphe', -100, -20, 160, 32);
  const drawing = make('pen', '', 20, -60, 40, 20, { points: [{ x: 0, y: 20 }, { x: 20, y: 0 }, { x: 40, y: 20 }] });
  const line = make('line', '', -280, 40, 60, 40, { points: [{ x: 0, y: 40 }, { x: 60, y: 0 }] });
  const last = make('ellipse', 'Fin', 20, 40, 80, 60);
  // Une liaison attachée d’un seul côté garde son bout libre dans le dessin.
  const half = make('connector', '', -240, -150, 100, 180, { fromId: note.id, points: [{ x: 0, y: 0 }, { x: 100, y: 180 }] });
  const link = make('connector', '', -180, -150, 80, 15, { fromId: note.id, toId: shape.id });
  const sized = [note, shape, turned, title, plain, drawing, line, half, last];
  const board = await boardWith(page, [...sized, link]);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();

  // Le cadre va de (-300, -200) à (100, 100) : tirer son coin de (200, 150) l’agrandit une fois et demie.
  await pullCorner(page, canvas, { x: 100, y: 100 }, 200, 150);
  const larger = [...sized.map(scaledFrom(-300, -200, 1.5)), link];
  await expectObjects(page, board, larger);
  expect(scaling(larger[3]).fontSize).toBe(30);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, [...sized, link]);
  await canvas.press('Control+Shift+z');
  await expectObjects(page, board, larger);

  // Un texte ne passe jamais sous 8 : le plus petit des deux arrête toute la sélection.
  await pullCorner(page, canvas, { x: 300, y: 250 }, -580, -430);
  const smallest = larger.slice(0, -1).map(scaledFrom(-300, -200, 8 / 30));
  await expectObjects(page, board, [...smallest, link]);
});

test('the keyboard scales a mixed selection around its middle, connected or not', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  const objects = [make('sticky', 'Gauche', -260, -80, 160, 160), make('rect', 'Droite', 100, -80, 160, 160)];
  const board = await boardWith(page, objects);
  const receipts = await slowReceipts(page);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  receipts.hold();
  await canvas.press('Control+Alt+Shift+Equal');
  await canvas.press('Control+Alt+Shift+Equal');
  // Le second appui n’attend pas la réponse au premier.
  await expect.poll(() => receipts.waiting()).toBeGreaterThan(0);
  await expectObjects(page, board, objects.map(scaledFrom(0, 0, keyStep ** 2)));
  receipts.resume();
  await canvas.press('Control+z');
  await canvas.press('Control+z');
  await expectObjects(page, board, objects);
});

test('a group scales by its corners and leaves whole the area it outgrows', async ({ page }) => {
  await registerByApi(page, 'Anne Groupe');
  const area = make('frame', 'Zone', -300, -200, 460, 400);
  const groupId = randomUUID();
  const members = [make('sticky', 'Un', -270, -170, 120, 100, { groupId, frameParentId: area.id }),
    make('rect', 'Deux', -126, -120, 120, 100, { groupId, frameParentId: area.id })];
  const board = await boardWith(page, [area, ...members]);
  const canvas = await openBoard(page, board);
  const first = await corner(canvas, { x: -210, y: -160 });
  await page.mouse.click(first.x, first.y);
  await expect(several(page)).toBeVisible();

  // Le groupe mesure 264 × 150 : une fois et demie tient dans la zone, deux fois et demie non.
  await pullCorner(page, canvas, { x: -6, y: -20 }, 132, 75);
  const larger = members.map(scaledFrom(-270, -170, 1.5));
  await expectObjects(page, board, [area, ...larger]);
  await pullCorner(page, canvas, { x: 126, y: 55 }, 264, 150);
  const outside = members.map(scaledFrom(-270, -170, 2.5)).map(object => ({ ...object, frameParentId: null }));
  await expectObjects(page, board, [area, ...outside]);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, [area, ...larger]);
});

test('a text and a drawing leave the area they outgrow, and come back in one undo', async ({ page }) => {
  await registerByApi(page, 'Anne Débord');
  const area = make('frame', 'Zone', -300, -200, 400, 300);
  const inside = [make('text', 'Texte', -280, -180, 100, 28, { fontSize: 20, frameParentId: area.id }),
    make('pen', '', -120, -120, 60, 40, { points: [{ x: 0, y: 0 }, { x: 60, y: 40 }], frameParentId: area.id })];
  const board = await boardWith(page, [area, ...inside]);
  const canvas = await openBoard(page, board);
  const start = await corner(canvas, { x: -290, y: -190 });
  const end = await corner(canvas, { x: -50, y: -70 });
  await page.keyboard.down('Shift');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(several(page)).toBeVisible();

  // L’ensemble mesure 220 × 100. Agrandi quatre fois, chacun des deux dépasse la zone.
  await pullCorner(page, canvas, { x: -60, y: -80 }, 660, 300);
  await expectObjects(page, board, [area, ...inside.map(scaledFrom(-280, -180, 4)).map(object => ({ ...object, frameParentId: null }))]);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, [area, ...inside]);
});

test('an area or a locked object in the selection leaves no shared handle', async ({ page }) => {
  await registerByApi(page, 'Anne Limite');
  const note = make('sticky', 'Post-it', -300, -100, 120, 100);
  const locked = make('rect', 'Fixe', -100, -100, 120, 100, { locked: true });
  const area = make('frame', 'Zone', 120, -100, 200, 160);
  const shape = make('rect', 'Libre', -300, 120, 120, 100);
  const board = await boardWith(page, [note, locked, area, shape]);
  const canvas = await openBoard(page, board);
  // En haut à gauche de l’objet ; pour la zone, sur son titre.
  const choose = async object => {
    const point = await corner(canvas, { x: object.x + 20, y: object.y + (object === area ? -8 : 12) });
    await page.mouse.click(point.x, point.y);
  };
  const cursorAt = async (x, y) => {
    const point = await corner(canvas, { x: x + 5, y: y + 5 });
    await page.mouse.move(point.x, point.y);
    return canvas.evaluate(element => getComputedStyle(element).cursor);
  };
  // Le même geste sur deux objets libres donne des poignées.
  for (const [other, right, bottom, cursor] of [[locked, 20, 0, 'default'], [area, 320, 60, 'default'], [shape, -180, 220, 'nwse-resize']]) {
    await canvas.press('Escape');
    await choose(note);
    await page.keyboard.down('Shift');
    await choose(other);
    await page.keyboard.up('Shift');
    await expect(several(page)).toBeVisible();
    expect(await cursorAt(right, bottom)).toBe(cursor);
  }
});
