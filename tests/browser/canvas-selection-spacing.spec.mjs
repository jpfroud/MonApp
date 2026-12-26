import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, redoReady, registerByApi, slowReceipts, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });

const note = (text, x, y, extra = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 100, ...extra });
const columns = page => page.getByRole('slider', { name: 'Écart entre les colonnes', exact: true });
const rows = page => page.getByRole('slider', { name: 'Écart entre les rangées', exact: true });
/** Deux rangées, trois colonnes à 24 l’une de l’autre, la dernière case vide. */
const gridOfFive = () => [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1]].map(([column, row]) =>
  note(`Case ${column}-${row}`, -250 + column * 144, -150 + row * 124));

async function openBoard(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  return page.getByTestId('board-canvas');
}

async function importedBoard(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Écart des colonnes', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  return board.id;
}

const scene = async (page, board) => (await page.request.get(`/api/boards/${board}`)).json();
const boxes = objects => objects.map(({ x, y, w, h }) => [x, y, w, h]);
async function expectBoxes(page, board, objects) {
  await expect.poll(async () => {
    const saved = new Map((await scene(page, board)).objects.map(object => [object.id, object]));
    return boxes(objects.map(({ id }) => saved.get(id)));
  }).toEqual(boxes(objects));
}

/** Messages d’écriture envoyés par la page. */
function writes(page) {
  const sent = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const { type, operations } = JSON.parse(String(payload));
    if (type === 'op' || type.startsWith('op-batch')) sent.push([type, operations?.length ?? 1]);
  }));
  return sent;
}

/** Retient les écritures de la page : elles attendent, ou se perdent avec la connexion. */
async function heldWrites(page) {
  const late = [];
  let held = false;
  let server;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    server = socket.connectToServer();
    socket.onMessage(wire => { if (held && JSON.parse(String(wire)).type.startsWith('op')) late.push(wire); else server.send(wire); });
  });
  return { hold: () => { held = true; }, waiting: () => late.length, lose: () => { held = false; late.length = 0; },
    deliver: () => { held = false; for (const wire of late.splice(0)) server.send(wire); } };
}

/** Modifications gardées par le navigateur tant que le serveur ne les a pas confirmées. */
const keptDrafts = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('canevif-drafts', 1);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const count = open.result.transaction('operations').objectStore('operations').count();
    count.onsuccess = () => { open.result.close(); resolve(count.result); };
    count.onerror = () => reject(count.error);
  };
}));

async function screenPoint(canvas, x, y) {
  const surface = await canvas.boundingBox();
  return { x: surface.x + surface.width / 2 + x, y: surface.y + surface.height / 2 + y };
}

/** Choisit les objets un par un, en évitant leur milieu où un trait peut passer. */
async function selectNotes(page, canvas, ...objects) {
  for (const [index, { x, y }] of objects.entries()) {
    const point = await screenPoint(canvas, x + 60, y + 12);
    if (index) await page.keyboard.down('Shift');
    await page.mouse.click(point.x, point.y);
    if (index) await page.keyboard.up('Shift');
  }
}

/** Point d’un trait, pris à mi-hauteur de la première rangée ou à mi-largeur de la première colonne. */
const secondColumnLine = { x: 26, y: -100 };
const rowLine = { x: -190, y: -38 };

test('pulling a line gives every column the same gap in steps of 24, undone in one step', async ({ page }) => {
  await registerByApi(page, 'Anne Écart');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const sent = writes(page);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  await expect(rows(page)).toHaveAttribute('aria-valuenow', '24');

  const line = await screenPoint(canvas, secondColumnLine.x, secondColumnLine.y);
  await page.mouse.move(line.x, line.y);
  await expect(canvas).toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down();
  await page.mouse.move(line.x + 60, line.y, { steps: 3 });
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '72');
  await page.keyboard.press('Escape');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  await page.mouse.up();
  expect(sent).toEqual([]);

  // Le deuxième trait suit le pointeur : 108 de plus se partagent en 72 pour le premier intervalle et une moitié du second.
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x + 108, line.y, { steps: 4 });
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '96');
  await expect(rows(page)).toHaveAttribute('aria-valuenow', '24');
  expect(sent).toEqual([]);
  await page.mouse.up();
  const wide = notes.map((object, index) => ({ ...object, x: object.x + [0, 72, 144, 0, 72][index] }));
  await expectBoxes(page, board, wide);
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect((await scene(page, board)).objects.map(object => object.text).sort()).toEqual(notes.map(object => object.text).sort());

  // Les rangées se règlent à part, et se touchent au plus près sans se recouvrir.
  const between = await screenPoint(canvas, rowLine.x, rowLine.y);
  await page.mouse.move(between.x, between.y);
  await expect(canvas).toHaveCSS('cursor', 'ns-resize');
  await page.mouse.down();
  await page.mouse.move(between.x, between.y - 90, { steps: 4 });
  await expect(rows(page)).toHaveAttribute('aria-valuenow', '0');
  await page.mouse.up();
  const close = wide.map((object, index) => ({ ...object, y: object.y - (index > 2 ? 24 : 0) }));
  await expectBoxes(page, board, close);

  await undoReady(page);
  await canvas.press('Control+z');
  await expectBoxes(page, board, wide);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectBoxes(page, board, notes);
  await redoReady(page);
  await canvas.press('Control+Shift+z');
  await expectBoxes(page, board, wide);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '96');
});

/** Couleur peinte par le canevas en un point du tableau, à la taille d’un pixel de l’écran. */
async function ink(page, points) {
  return page.getByTestId('board-canvas').evaluate((canvas, places) => {
    const box = canvas.getBoundingClientRect(), scale = canvas.width / box.width, context = canvas.getContext('2d');
    return places.map(([x, y]) => {
      const [red, green, blue, alpha] = context.getImageData(Math.round((box.width / 2 + x) * scale), Math.round((box.height / 2 + y) * scale), 1, 1).data;
      if (alpha < 20) return 'vide';
      if (alpha < 90) return blue > red ? 'bleu clair' : 'autre';
      return red > 250 && green > 250 && blue > 250 ? 'blanc' : blue > red + 60 ? 'bleu' : 'autre';
    });
  }, points);
}

test('the handles sit on the corners of the whole selection and the pulled gap fills with blue', async ({ page }) => {
  await registerByApi(page, 'Anne Dessin');
  const board = await importedBoard(page, gridOfFive());
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(columns(page)).toBeAttached();
  const painted = async (points, expected) => expect.poll(() => ink(page, points)).toEqual(points.map(() => expected));
  // L’ensemble va de (-250, -150) à (158, 74).
  await painted([[-255, -155], [163, -155], [-255, 79], [163, 79]], 'blanc');
  await painted([[-125, -45], [-111, -45], [-125, -31], [-111, -31]], 'vide');
  await painted([[-118, -100], [26, -100], [-46, -38]], 'bleu');
  // Le trait est court : il ne traverse plus la sélection.
  await painted([[-118, -130], [26, -130], [-190, -38]], 'vide');
  const line = await screenPoint(canvas, secondColumnLine.x, secondColumnLine.y);
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x + 108, line.y, { steps: 4 });
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '96');
  // Le deuxième intervalle va maintenant de 86 à 182, trait à 134. Lui seul se remplit, sur toute la hauteur de la sélection.
  await painted([[100, -140], [170, -140], [100, 40], [170, 40]], 'bleu clair');
  await painted([[134, -100]], 'bleu');
  await painted([[-110, -140], [-50, -140]], 'vide');
  await painted([[307, -155], [307, 79]], 'blanc');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await painted([[163, -155], [163, 79]], 'blanc');
});

test('the keyboard sets each gap and gives the focus back to the board', async ({ page }) => {
  await registerByApi(page, 'Anne Clavier');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await columns(page).focus();
  const spaced = (across, down) => notes.map((object, index) => ({ ...object, x: object.x + [0, 1, 2, 0, 1][index] * across, y: object.y + (index > 2 ? down : 0) }));
  // Des appuis rapprochés s’ajoutent, même avant que l’écran n’ait montré le précédent.
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'PageUp']) await page.keyboard.press(key);
  await expectBoxes(page, board, spaced(144, 0));
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '168');
  await page.keyboard.press('Home');
  await expectBoxes(page, board, spaced(-24, 0));
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '0');
  await page.keyboard.press('Tab');
  await expect(rows(page)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expectBoxes(page, board, spaced(-24, 24));
  await expect(rows(page)).toHaveAttribute('aria-valuenow', '48');
  await page.keyboard.press('Escape');
  await expect(canvas).toBeFocused();
  await expect(rows(page)).toBeAttached();
  await canvas.press('Control+z');
  await expectBoxes(page, board, spaced(-24, 0));
});

test('a finger pulls the line and a second finger cancels the gesture', async ({ page }) => {
  await registerByApi(page, 'Anne Doigt');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(columns(page)).toBeAttached();
  // Dix pixels à côté du trait : la prise est plus large au doigt qu’à la souris.
  const line = await screenPoint(canvas, secondColumnLine.x + 10, secondColumnLine.y);
  await canvas.evaluate(surface => {
    Object.defineProperty(surface, 'setPointerCapture', { configurable: true, value: () => {} });
    window.finger = (name, id, x, y) => surface.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerType: 'touch',
      pointerId: id, isPrimary: id === 41, button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
  });
  const finger = (...event) => page.evaluate(values => { window.finger(...values); }, event);
  await finger('pointerdown', 41, line.x, line.y);
  await finger('pointermove', 41, line.x + 108, line.y);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '96');
  await finger('pointerdown', 42, line.x, line.y + 200);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  await finger('pointerup', 42, line.x, line.y + 200);
  await finger('pointerup', 41, line.x + 108, line.y);
  await expectBoxes(page, board, notes);

  await finger('pointerdown', 41, line.x, line.y);
  await finger('pointermove', 41, line.x + 36, line.y);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '48');
  await finger('pointerup', 41, line.x + 36, line.y);
  await expectBoxes(page, board, notes.map((object, index) => ({ ...object, x: object.x + [0, 24, 48, 0, 24][index] })));
});

test('only an aligned, unlocked and editable selection offers its gaps', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Limites');
  const aligned = [note('A', -250, -150), note('B', -106, -150)];
  const groupId = randomUUID();
  const others = { décalée: note('C', -200, 60), verrouillée: note('D', 38, -150, { locked: true }), diagonale: note('E', 60, 60),
    tournée: note('F', -250, 200, { rotation: 30, rotationActive: true }), groupée: note('G', 182, -150, { groupId }) };
  const board = await importedBoard(page, [...aligned, ...Object.values(others), note('H', 326, -150, { groupId })]);
  const canvas = await openBoard(page, board);
  const click = async (view, surface, { x, y }, modifiers = []) => {
    const point = await screenPoint(surface, x + 60, y + 12);
    for (const key of modifiers) await view.keyboard.down(key);
    await view.mouse.click(point.x, point.y);
    for (const key of modifiers) await view.keyboard.up(key);
  };
  const line = await screenPoint(canvas, -118, -100);

  await click(page, canvas, aligned[0]);
  await click(page, canvas, aligned[1], ['Shift']);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  await expect(rows(page)).toHaveCount(0);
  await page.mouse.move(line.x, line.y);
  await expect(canvas).toHaveCSS('cursor', 'ew-resize');

  for (const other of Object.values(others)) {
    await canvas.press('Escape');
    await click(page, canvas, aligned[0]);
    await click(page, canvas, aligned[1], ['Shift']);
    await expect(columns(page)).toHaveCount(1);
    await click(page, canvas, other, ['Shift']);
    await expect(page.getByRole('slider', { name: /^Écart entre/ })).toHaveCount(0);
    await page.mouse.move(line.x, line.y);
    await expect(canvas).toHaveCSS('cursor', 'default');
  }

  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const reader = await readerContext.newPage();
    await grantByApi(page, board, await registerByApi(reader, 'Benoît Lecture'), 'viewer');
    const surface = await openBoard(reader, board);
    await click(reader, surface, aligned[0]);
    await click(reader, surface, aligned[1], ['Shift']);
    await reader.mouse.move(line.x, line.y);
    await expect(surface).toHaveCSS('cursor', 'default');
    await expect(reader.getByRole('slider', { name: /^Écart entre/ })).toHaveCount(0);
  } finally { await readerContext.close(); }
});

test('a note moved by someone else during the gesture cancels it without writing anything', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Simultané');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const sent = writes(page);
  const canvas = await openBoard(page, board);
  const peerContext = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const peer = await peerContext.newPage();
    await grantByApi(page, board, await registerByApi(peer, 'Benoît Simultané'), 'editor');
    const peerCanvas = await openBoard(peer, board);
    await canvas.press('Control+a');
    await expect(columns(page)).toBeAttached();
    const line = await screenPoint(canvas, secondColumnLine.x, secondColumnLine.y);
    await page.mouse.move(line.x, line.y);
    await page.mouse.down();
    await page.mouse.move(line.x + 60, line.y, { steps: 3 });
    await expect(columns(page)).toHaveAttribute('aria-valuenow', '72');

    const from = await screenPoint(peerCanvas, notes[2].x + 60, notes[2].y + 12);
    await peer.mouse.move(from.x, from.y);
    await peer.mouse.down();
    await peer.mouse.move(from.x + 90, from.y + 150, { steps: 4 });
    await peer.mouse.up();
    await expect(page.getByText('La sélection a changé pendant le réglage de l’écart. Réessayez.')).toBeVisible();
    await page.mouse.move(line.x + 90, line.y);
    await page.mouse.up();
    await expect(columns(page)).toHaveCount(0);
    expect(sent).toEqual([]);

    // La grille revenue, le curseur se pose sur son intervalle sans attendre un geste.
    await undoReady(peer);
    await peerCanvas.press('Control+z');
    await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
    await expect.poll(async () => { const { width, height } = await columns(page).boundingBox(); return [width, height]; }).toEqual([24, 224]);
    // Au clavier aussi : le curseur disparaît, le focus revient au tableau.
    await columns(page).focus();
    await redoReady(peer);
    await peerCanvas.press('Control+Shift+z');
    await expect(columns(page)).toHaveCount(0);
    await expect(canvas).toBeFocused();
    const saved = (await scene(page, board)).objects;
    for (const object of notes.filter((_, index) => index !== 2)) {
      expect(saved.find(({ id }) => id === object.id)).toMatchObject({ x: object.x, y: object.y });
    }
  } finally { await peerContext.close(); }
});

test('notes spread out of their area leave it, and the area stays in place', async ({ page }) => {
  await registerByApi(page, 'Anne Zone');
  const area = { id: randomUUID(), type: 'frame', text: 'Zone', x: -300, y: -200, w: 460, h: 260 };
  const inside = [0, 1, 2].map(column => note(`Colonne ${column}`, -270 + column * 144, -120, { frameParentId: area.id }));
  const board = await importedBoard(page, [area, ...inside]);
  const canvas = await openBoard(page, board);
  await selectNotes(page, canvas, ...inside);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  const line = await screenPoint(canvas, -138, -70);
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x + 60, line.y, { steps: 4 });
  await page.mouse.up();
  const parents = async () => {
    const saved = new Map((await scene(page, board)).objects.map(object => [object.id, object]));
    return [area, ...inside].map(({ id }) => [saved.get(id).x, saved.get(id).frameParentId ?? null]);
  };
  await expect.poll(parents).toEqual([[-300, null], [-270, area.id], [-6, area.id], [258, null]]);
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(parents).toEqual([[-300, null], [-270, area.id], [-126, area.id], [18, area.id]]);
});

test('notes scaled past the edge of their area leave it, and come back in one undo', async ({ page }) => {
  await registerByApi(page, 'Anne Agrandit');
  const area = { id: randomUUID(), type: 'frame', text: 'Zone', x: -300, y: -200, w: 460, h: 400 };
  const inside = [0, 1].map(column => note(`Colonne ${column}`, -270 + column * 144, -170, { frameParentId: area.id }));
  const board = await importedBoard(page, [area, ...inside]);
  const canvas = await openBoard(page, board);
  await selectNotes(page, canvas, ...inside);
  const pull = async by => {
    const saved = (await scene(page, board)).objects.find(({ id }) => id === inside[1].id);
    const grip = await screenPoint(canvas, saved.x + saved.w + 5, saved.y + saved.h + 5);
    await page.mouse.move(grip.x, grip.y);
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
    await page.mouse.down();
    await page.mouse.move(grip.x + by, grip.y + by * 100 / 264, { steps: 4 });
    await page.mouse.up();
  };
  const places = async () => {
    const saved = new Map((await scene(page, board)).objects.map(object => [object.id, object]));
    return [area, ...inside].map(({ id }) => [Math.round(saved.get(id).w), saved.get(id).frameParentId ?? null]);
  };
  // La seconde note finit d’abord à 126, encore dans la zone, puis à 390, dehors.
  await pull(132);
  await expect.poll(places).toEqual([[460, null], [180, area.id], [180, area.id]]);
  await pull(264);
  await expect.poll(places).toEqual([[460, null], [300, area.id], [300, null]]);
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(places).toEqual([[460, null], [180, area.id], [180, area.id]]);
  await redoReady(page);
  await canvas.press('Control+Shift+z');
  await expect.poll(places).toEqual([[460, null], [300, area.id], [300, null]]);
  await pull(-396);
  await expect.poll(places).toEqual([[460, null], [120, area.id], [120, area.id]]);
});

test('an object lying between two selected ones keeps its click', async ({ page }) => {
  await registerByApi(page, 'Anne Milieu');
  const [first, middle, last] = [-250, -106, 38].map((x, index) => note(`Note ${index}`, x, -150));
  const board = await importedBoard(page, [first, middle, last]);
  const canvas = await openBoard(page, board);
  await selectNotes(page, canvas, first, last);
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '168');
  const between = await screenPoint(canvas, -46, -100);
  await page.mouse.move(between.x, between.y);
  await expect(canvas).not.toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down();
  await page.keyboard.down('Control');
  await page.mouse.move(between.x + 20, between.y + 160, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expectBoxes(page, board, [first, { ...middle, x: middle.x + 20, y: middle.y + 160 }, last]);
  await expect(columns(page)).toHaveCount(0);
});

test('a line is still pulled over a shape that carries the selection, or over a locked one', async ({ page }) => {
  await registerByApi(page, 'Anne Fond');
  const shape = (text, box, extra = {}) => ({ id: randomUUID(), type: 'rect', text, ...box, ...extra });
  const carrier = shape('Fond', { x: -400, y: -260, w: 800, h: 520 });
  const locked = shape('Verrouillée', { x: -130, y: -140, w: 40, h: 160 }, { locked: true });
  const notes = [0, 1, 2].map(column => note(`Colonne ${column}`, -250 + column * 144, -100));
  const board = await importedBoard(page, [carrier, locked, ...notes]);
  const canvas = await openBoard(page, board);
  // L’ordre des clics ne compte pas : seule la place des objets fait les colonnes.
  await selectNotes(page, canvas, ...notes.toReversed());
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  // Le premier trait passe sur la forme verrouillée, le second sur le fond seul.
  for (const [x, distance, gap] of [[-118, 12, 48], [62, 36, 72]]) {
    const line = await screenPoint(canvas, x, -50);
    await page.mouse.move(line.x, line.y);
    await expect(canvas).toHaveCSS('cursor', 'ew-resize');
    await page.mouse.down();
    await page.mouse.move(line.x + distance, line.y, { steps: 4 });
    await page.mouse.up();
    await expect(columns(page)).toHaveAttribute('aria-valuenow', String(gap));
    await expectBoxes(page, board, [carrier, locked, ...notes.map((object, column) => ({ ...object, x: -250 + column * (120 + gap) }))]);
  }
});

test('a reaction painted between two rows keeps its click', async ({ page }) => {
  await registerByApi(page, 'Anne Réaction');
  const [above, below] = [note('Dessus', -60, -150), note('Dessous', -60, -26)];
  const board = await importedBoard(page, [above, below]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const path = `/api/boards/${board}/sticky-reactions/${above.id}`;
  const reactions = async () => (await page.request.get(`${path}?revision=0`, { headers })).json();
  const { createdRevision } = await reactions();
  expect((await page.request.put(path, { headers, data: { kind: 'approve', createdRevision, present: true } })).status()).toBe(200);
  const reacted = await reactions();
  const canvas = await openBoard(page, board);
  await selectNotes(page, canvas, above, below);
  await expect(rows(page)).toHaveAttribute('aria-valuenow', '24');
  // La pastille occupe le début de l’intervalle ; le reste du trait se tire.
  const [chip, free] = [await screenPoint(canvas, -48, -38), await screenPoint(canvas, 40, -38)];
  await page.mouse.move(free.x, free.y);
  await expect(canvas).toHaveCSS('cursor', 'ns-resize');
  await expect.poll(async () => {
    await page.mouse.move(chip.x + 2, chip.y);
    await page.mouse.move(chip.x, chip.y);
    return canvas.evaluate(surface => getComputedStyle(surface).cursor);
  }).toBe('pointer');
  await page.mouse.click(chip.x, chip.y);
  await expect.poll(reactions).not.toEqual(reacted);
  await expectBoxes(page, board, [above, below]);
});

test('a gap wider than usual follows the pointer and the keys from where it is', async ({ page }) => {
  await registerByApi(page, 'Anne Large');
  const large = (text, x) => note(text, x, -400, { w: 1600, h: 800 });
  const [left, right] = [large('Gauche', -4000), large('Droite', 1800)];
  const board = await importedBoard(page, [left, right]);
  expect((await page.request.put(`/api/boards/${board}/start-view`, { data: { x: 0, y: 0, zoom: 0.1 } })).status()).toBe(200);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '4200');
  await expect(columns(page)).toHaveAttribute('aria-valuemax', '4200');
  await columns(page).focus();
  await page.keyboard.press('ArrowRight');
  await expectBoxes(page, board, [left, { ...right, x: -2400 + 4224 }]);
  const line = await screenPoint(canvas, (-2400 + 2112) / 10, 0);
  await page.mouse.move(line.x, line.y);
  await expect(canvas).toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down();
  await page.mouse.move(line.x + 60, line.y, { steps: 3 });
  await page.mouse.up();
  await expectBoxes(page, board, [left, { ...right, x: -2400 + 4224 + 1200 }]);
});

test('up to two hundred objects take a new gap, beyond that no line is offered', async ({ page }) => {
  await registerByApi(page, 'Anne Nombre');
  const notes = Array.from({ length: 201 }, (_, index) => ({ ...note('', -430 + index % 17 * 54, -320 + Math.floor(index / 17) * 54), w: 30, h: 30 }));
  const board = await importedBoard(page, notes);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  await expect(columns(page)).toHaveCount(0);
  const last = await screenPoint(canvas, notes[200].x + 6, notes[200].y + 6);
  await page.keyboard.down('Shift');
  await page.mouse.click(last.x, last.y);
  await page.keyboard.up('Shift');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  await columns(page).focus();
  await page.keyboard.press('ArrowRight');
  await expectBoxes(page, board, notes.map((object, index) => index === 200 ? object : { ...object, x: object.x + index % 17 * 24 }));
  await canvas.press('Control+z');
  await expectBoxes(page, board, notes);
});

test('moving several loose notes, by drag or by arrow key, is undone in one step', async ({ page }) => {
  await registerByApi(page, 'Anne Déplacement');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  const from = await screenPoint(canvas, notes[0].x + 60, notes[0].y + 12);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down('Control');
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  const moved = notes.map(object => ({ ...object, x: object.x + 40, y: object.y + 30 }));
  await expectBoxes(page, board, moved);
  await canvas.press('ArrowRight');
  await expect.poll(async () => (await scene(page, board)).objects.find(({ id }) => id === notes[0].id).x).toBeGreaterThan(moved[0].x);
  await canvas.press('Control+z');
  await expectBoxes(page, board, moved);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectBoxes(page, board, notes);
});

test('moves and gaps add up while the server has not answered yet', async ({ page }) => {
  await registerByApi(page, 'Anne Lenteur');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const receipts = await slowReceipts(page);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  receipts.hold();
  for (let press = 0; press < 4; press++) await canvas.press('Shift+ArrowRight');
  await columns(page).focus();
  for (let press = 0; press < 3; press++) await page.keyboard.press('ArrowRight');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '96');
  await expect(page.getByText('Attendez la fin de la synchronisation')).toHaveCount(0);
  const spread = notes.map((object, index) => ({ ...object, x: object.x + 40 + [0, 72, 144, 0, 72][index] }));
  await expectBoxes(page, board, spread);
  receipts.resume();
  await canvas.focus();
  for (let press = 0; press < 3; press++) await canvas.press('Control+z');
  await expectBoxes(page, board, notes.map(object => ({ ...object, x: object.x + 40 })));
  for (let press = 0; press < 4; press++) await canvas.press('Control+z');
  await expectBoxes(page, board, notes);
});

test('a move of several notes that never left the browser is sent after a reload', async ({ page }) => {
  await registerByApi(page, 'Anne Coupure');
  const notes = gridOfFive();
  const board = await importedBoard(page, notes);
  const writing = await heldWrites(page);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
  writing.hold();
  await canvas.press('Shift+ArrowRight');
  await columns(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(columns(page)).toHaveAttribute('aria-valuenow', '48');
  // Cinq notes déplacées, puis trois écartées.
  await expect.poll(() => keptDrafts(page)).toBe(8);
  expect((await scene(page, board)).objects.map(({ x }) => x)).toEqual(notes.map(({ x }) => x));
  writing.lose();
  await page.reload();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expectBoxes(page, board, notes.map((object, index) => ({ ...object, x: object.x + 10 + [0, 24, 48, 0, 24][index] })));
  await expect.poll(() => keptDrafts(page)).toBe(0);
});

test('a note deleted by someone else does not hold back the others that move with it', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Attente');
  const notes = gridOfFive();
  const [deleted, ...others] = notes;
  const board = await importedBoard(page, notes);
  const writing = await heldWrites(page);
  const canvas = await openBoard(page, board);
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    await grantByApi(page, board, await registerByApi(member, 'Benoît Attente'), 'editor');
    await member.goto('/');
    await canvas.press('Control+a');
    await expect(columns(page)).toHaveAttribute('aria-valuenow', '24');
    writing.hold();
    await canvas.press('Shift+ArrowRight');
    await expect.poll(writing.waiting).toBeGreaterThan(0);
    await writeAs(member, board, { kind: 'delete', objectId: deleted.id });
    writing.deliver();
    await expectBoxes(page, board, others.map(object => ({ ...object, x: object.x + 10 })));
    await undoReady(page);
    await canvas.press('Control+z');
    await expectBoxes(page, board, others);
    // Le tableau reste utilisable : un nouveau geste part et s’annule.
    await canvas.press('Escape');
    await selectNotes(page, canvas, others[2], others[3]);
    await canvas.press('Shift+ArrowRight');
    await expectBoxes(page, board, others.map((object, index) => index < 2 ? object : { ...object, x: object.x + 10 }));
    await undoReady(page);
    await canvas.press('Control+z');
    await expectBoxes(page, board, others);
    expect((await scene(page, board)).objects.map(({ id }) => id)).not.toContain(deleted.id);
  } finally { await memberContext.close(); }
});
