import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, slowReceipts, undoReady } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });

const note = (text, x, y, extra = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 100, ...extra });
/** Trois notes posées de travers : aucun trait d’espacement ne passe entre elles. */
const scattered = () => [note('Haut', -300, -200), note('Droite', 60, -130), note('Bas', -170, 60)];
/** Un point du cadre de la sélection où rien n’est posé. */
const empty = { x: -60, y: -40 };

async function boardWith(page, objects, textFormats) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post('/api/boards/import', { headers: { 'X-MonApp-Account': user.id }, data: textFormats
    ? { format: 'canevif-board', version: 2, name: 'Vide de la sélection', scene: { objects, textFormats } } : { name: 'Vide de la sélection', objects } });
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
  // Tirée par la note verrouillée elle-même, la sélection suit aussi, et l’ensemble reste choisi après un simple clic.
  const { x, y } = await screenPoint(canvas, { x: 60, y: 252 });
  await page.mouse.click(x, y);
  await pull(page, canvas, { x: 60, y: 252 }, -30, -20);
  await expectPlaces(page, board, [...moved(group, 80, 20), ...moved([free], 10, 10), locked]);
});

test('objects move together whatever the order they were chosen in', async ({ page }) => {
  await registerByApi(page, 'Anne Envers');
  const groupId = randomUUID();
  const [first, second, last] = [note('Premier', -300, -200, { groupId }), note('Deuxième', -20, -60, { groupId }), note('Dernier', -300, 120)];
  const { board, canvas } = await boardWith(page, [first, second, last]);
  // Le dernier posé d’abord, puis le groupe pris par son second membre : l’inverse de l’ordre du tableau.
  await choose(page, canvas, last, second);
  await expect(several(page)).toBeVisible();
  await pull(page, canvas, { x: -240, y: 132 }, 60, 40);
  await expectPlaces(page, board, moved([first, second, last], 60, 40));
  await pull(page, canvas, { x: -60, y: 100 }, -60, -40);
  await expectPlaces(page, board, [first, second, last]);
});

test('a group held by a locked member lets the rest of the selection go', async ({ page }) => {
  await registerByApi(page, 'Anne Retenue');
  const groupId = randomUUID();
  const group = [note('Retenue', -300, -200, { groupId }), note('Verrouillée', -20, -60, { groupId, locked: true })];
  const free = note('Libre', -300, 120);
  const { board, canvas } = await boardWith(page, [...group, free]);
  await choose(page, canvas, free, group[0]);
  await pull(page, canvas, { x: -240, y: -188 }, 40, 30);
  await expectPlaces(page, board, [...group, ...moved([free], 40, 30)]);
});

test('a selection whose objects are all locked stays in place', async ({ page }) => {
  await registerByApi(page, 'Anne Verrous');
  const notes = scattered().map(object => ({ ...object, locked: true }));
  const { board, canvas } = await boardWith(page, notes);
  await choose(page, canvas, ...notes);
  await expect(page.getByRole('button', { name: 'Déverrouiller les post-it', exact: true })).toBeVisible();
  const { revision } = await scene(page, board);
  await pull(page, canvas, empty, 60, 40);
  await pull(page, canvas, { x: -240, y: -188 }, 60, 40);
  const after = await scene(page, board);
  expect([after.revision, places(after.objects)]).toEqual([revision, places(notes)]);
});

test('a line drawn across the selection keeps its own drag', async ({ page }) => {
  await registerByApi(page, 'Anne Flèche');
  const arrow = { id: randomUUID(), type: 'connector', x: -340, y: -240, w: 560, h: 440, points: [{ x: 0, y: 0 }, { x: 560, y: 440 }] };
  const notes = scattered();
  const { board, canvas } = await boardWith(page, [arrow, ...notes]);
  await choose(page, canvas, ...notes);
  // La flèche passe par le milieu du vide, et son rectangle contient toute la sélection.
  await pull(page, canvas, { x: -60, y: -20 }, 50, 30);
  await expectPlaces(page, board, [...moved([arrow], 50, 30), ...notes]);
});

test('an area that crosses the selection gives way to it, a small one inside keeps its edge', async ({ page }) => {
  await registerByApi(page, 'Anne Bords');
  const frame = (text, x, y, w, h, extra = {}) => ({ id: randomUUID(), type: 'frame', text, x, y, w, h, ...extra });
  // Le bord gauche de la grande zone passe dans le vide, entre les notes.
  const [large, locked, small] = [frame('Grande', -60, -300, 500, 600), frame('Verrouillée', -420, 0, 330, 40, { locked: true }), frame('Petite', -20, 20, 60, 60)];
  const notes = scattered();
  const { board, canvas } = await boardWith(page, [large, locked, small, ...notes]);
  await choose(page, canvas, ...notes);
  await pull(page, canvas, { x: -60, y: -10 }, 0, 24);
  await expectPlaces(page, board, [large, locked, small, ...moved(notes, 0, 24)]);
  await pull(page, canvas, { x: -240, y: 40 }, 0, -24);
  await expectPlaces(page, board, [large, locked, small, ...notes]);
  await pull(page, canvas, { x: -20, y: 50 }, 20, 0);
  await expectPlaces(page, board, [large, locked, ...moved([small], 20, 0), ...notes]);
});

test('a word that carries a link opens at the first click, even in a locked note under the selection', async ({ page }) => {
  await registerByApi(page, 'Anne Lien');
  const link = 'https://canevif-text-links.example.test/guide';
  const guide = note('Guide', -60, -90, { locked: true });
  const notes = [note('Gauche', -300, -200), note('Droite', 180, 60)];
  const { canvas } = await boardWith(page, [guide, ...notes], [{ objectId: guide.id, format: { version: 1, label: { basis: 'Guide', runs: [{ start: 0, end: 5, link }] } } }]);
  await choose(page, canvas, ...notes);
  const { x, y } = await screenPoint(canvas, { x: 0, y: -40 });
  await page.mouse.click(x, y);
  await expect(page.getByRole('list', { name: 'Destinations du texte', exact: true }).getByRole('link', { name: 'Guide', exact: true })).toHaveAttribute('href', link);
});

test('a reader pulls nothing', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Prêt');
  const notes = scattered();
  const { board } = await boardWith(page, notes);
  const context = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const reader = await context.newPage();
    await grantByApi(page, board, await registerByApi(reader, 'Camille Lecture'), 'viewer');
    await reader.goto(`/?board=${board}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const canvas = reader.getByTestId('board-canvas');
    await canvas.press('Control+a');
    await pull(reader, canvas, empty, 60, 40);
    await pull(reader, canvas, { x: -240, y: -188 }, 60, 40);
    expect(places((await scene(page, board)).objects)).toEqual(places(notes));
  } finally { await context.close(); }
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

test('a table that carries the selection stays in place; the first click chooses it, the next one its cell', async ({ page }) => {
  await registerByApi(page, 'Anne Tableau');
  const table = { id: randomUUID(), type: 'table', x: -400, y: -260, w: 800, h: 520, text: 'monapp-table/1\n' + JSON.stringify([['', ''], ['', '']]) };
  const notes = scattered();
  const { board, canvas } = await boardWith(page, [table, ...notes]);
  await choose(page, canvas, ...notes);
  await pull(page, canvas, empty, 40, 30);
  await expectPlaces(page, board, [table, ...moved(notes, 40, 30)]);
  const point = await screenPoint(canvas, empty);
  const cell = page.getByTestId('table-cell-editor');
  // Maj ajoute le tableau à la sélection sans ouvrir de cellule : il part avec les notes. Un second appui l’en retire.
  const toggle = async () => {
    await page.keyboard.down('Shift');
    await page.mouse.click(point.x, point.y);
    await page.keyboard.up('Shift');
  };
  await toggle();
  await pull(page, canvas, empty, 10, 10);
  await expectPlaces(page, board, [...moved([table], 10, 10), ...moved(notes, 50, 40)]);
  await toggle();
  await expect(cell).toHaveCount(0);
  await page.mouse.click(point.x, point.y);
  await expect(several(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lignes et colonnes' })).toBeVisible();
  await expect(cell).toHaveCount(0);
  await page.mouse.click(point.x, point.y);
  await expect(cell).toBeFocused();
});

test('a cell is chosen only in a table already chosen alone', async ({ page }) => {
  await registerByApi(page, 'Anne Cellule');
  const table = { id: randomUUID(), type: 'table', text: 'Cellule\tVoisine\nReste\tFin', x: -300, y: -120, w: 320, h: 120 };
  const locked = note('Verrouillée', 120, -120, { locked: true });
  const { canvas } = await boardWith(page, [table, locked]);
  const cell = page.getByTestId('table-cell-editor');
  const at = async (point, modifier) => {
    const { x, y } = await screenPoint(canvas, point);
    if (modifier) await page.keyboard.down(modifier);
    await page.mouse.click(x, y);
    if (modifier) await page.keyboard.up(modifier);
  };
  const [inTable, onLocked] = [{ x: -250, y: -90 }, { x: 180, y: -108 }];
  const tableBar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });

  // Choisi avec une note verrouillée : un clic ne prépare pas une cellule, qui s’ouvrirait plus tard toute seule.
  await at(onLocked);
  await at(inTable, 'Shift');
  await at(inTable);
  await at(onLocked, 'Shift');
  await expect(tableBar).toBeVisible();
  await expect(cell).toHaveCount(0);
  // Seul choisi, il quitte la sélection avec Maj ; un clic le reprend, le suivant choisit une cellule.
  await at(inTable, 'Shift');
  await expect(tableBar).toHaveCount(0);
  await expect(cell).toHaveCount(0);
  await at(inTable);
  await expect(tableBar).toBeVisible();
  await expect(cell).toHaveCount(0);
  await at(inTable);
  await expect(cell).toBeFocused();
});

test('Alt pulls copies out of the empty space and leaves the originals', async ({ page }) => {
  await registerByApi(page, 'Anne Copie');
  const notes = scattered();
  const [top, right, bottom] = notes;
  const { board, canvas } = await boardWith(page, notes);
  await choose(page, canvas, right, top, bottom);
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

test('a copy asked before the server has answered is made as soon as it has, a plain Alt click says nothing', async ({ page }) => {
  await registerByApi(page, 'Anne Attente');
  const notes = scattered();
  const receipts = await slowReceipts(page);
  const { board, canvas } = await boardWith(page, notes);
  const wait = page.getByText('La copie n’est pas possible pour le moment.', { exact: true });
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  receipts.hold();
  await pull(page, canvas, empty, 30, 20);
  const status = page.locator('#connection-status');
  await expect(status).toHaveText('Synchronisation');
  const start = await screenPoint(canvas, { x: empty.x + 30, y: empty.y + 20 });
  await page.keyboard.down('Alt');
  await page.mouse.click(start.x, start.y);
  await page.mouse.move(start.x + 90, start.y + 90, { steps: 3 });
  await page.evaluate(() => new Promise(painted => requestAnimationFrame(() => requestAnimationFrame(painted))));
  await expect(wait).toHaveCount(0);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 200, start.y + 150, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect(status).toHaveText('Synchronisation');
  await expect(wait).toHaveCount(0);
  expect((await scene(page, board)).objects).toHaveLength(3);
  receipts.resume();
  await expect(status).toHaveText('En direct');
  await expect.poll(async () => (await scene(page, board)).objects.length).toBe(6);
  await expectPlaces(page, board, moved(notes, 30, 20));
  // Les copies partent de la place confirmée des originaux.
  const originals = new Set(notes.map(({ id }) => id));
  const copies = (await scene(page, board)).objects.filter(({ id }) => !originals.has(id));
  expect(copies.map(({ x, y }) => [x, y]).sort()).toEqual(moved(notes, 230, 170).map(({ x, y }) => [x, y]).sort());
});

test('Alt never moves what it cannot copy, and says so', async ({ page }) => {
  await registerByApi(page, 'Anne Refus');
  const groupId = randomUUID();
  const drawing = { id: randomUUID(), type: 'pen', x: -300, y: -200, w: 90, h: 60, points: [{ x: 0, y: 0 }, { x: 90, y: 60 }] };
  const free = note('Libre', 60, 60);
  const group = [note('Un', -300, 140, { groupId }), { ...note('Deux', 60, 260, { groupId }), type: 'rect' }];
  const objects = [drawing, free, ...group];
  const { board, canvas } = await boardWith(page, objects);
  const refusal = page.getByText('Cette sélection ne se copie pas en la glissant. Essayez Ctrl+D.', { exact: true });
  const before = (await scene(page, board)).revision;
  const refuse = async (from, ...points) => {
    for (const [index, at] of points.entries()) {
      const point = await screenPoint(canvas, at);
      if (index) await page.keyboard.down('Shift');
      await page.mouse.click(point.x, point.y);
      if (index) await page.keyboard.up('Shift');
    }
    await expect(page.getByRole('button', { name: 'Filtrer par type', exact: true })).toBeVisible();
    const start = await screenPoint(canvas, from);
    await page.keyboard.down('Alt');
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 80, start.y + 60, { steps: 4 });
    await expect(refusal).toBeVisible();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    const { revision, objects: saved } = await scene(page, board);
    expect([revision, places(saved)]).toEqual([before, places(objects)]);
  };
  await refuse({ x: -40, y: -20 }, { x: -255, y: -170 }, { x: 120, y: 72 });
  await page.reload();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await refuse({ x: -60, y: 252 }, { x: -240, y: 152 });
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
