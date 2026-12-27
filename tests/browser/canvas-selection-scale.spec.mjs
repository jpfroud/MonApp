import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, redoReady, registerByApi, selectFromSearch, slowReceipts, undoReady, writeAs } from './support.mjs';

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
/** Agrandit autour de (`x`, `y`), le coin qui reste en place. Les points d’un tableau disent ses couleurs et ses fusions, pas un tracé. */
const scaledFrom = (x, y, scale) => object => ({ ...object, x: x + (object.x - x) * scale, y: y + (object.y - y) * scale, w: object.w * scale, h: object.h * scale,
  ...(object.type === 'text' && { fontSize: (object.fontSize ?? 23) * scale }),
  ...(object.points && object.type !== 'table' && { points: object.points.map(point => ({ x: point.x * scale, y: point.y * scale })) }) });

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

/** Choisit tout ce qu’entoure le rectangle tracé avec Maj, sauf la zone qui le contient. */
async function chooseWithin(page, canvas, from, to) {
  const [start, end] = [await corner(canvas, from), await corner(canvas, to)];
  await page.keyboard.down('Shift');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(several(page)).toBeVisible();
}

/** Direct que l’essai coupe puis rétablit. À poser avant d’ouvrir la page. */
async function cuttableLive(page) {
  const open = new Set();
  let cut = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (cut) { socket.close(); return; }
    open.add([socket, socket.connectToServer()]);
  });
  return { cut: () => { cut = true; for (const ends of open) for (const end of ends) end.close(); open.clear(); }, restore: () => { cut = false; } };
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

test('objects of every kind scale together as one drawing, undone in one step', async ({ page }) => {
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
  const card = make('card', 'Tâche', -90, 30, 100, 60);
  const image = make('image', '', 60, -195, 40, 40, { url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' });
  // Une cellule jaune, et les deux premières de l’en-tête fusionnées.
  const table = make('table', 'Nom\tRôle\tDate\nAna\tPilote\tLundi', -200, 40, 100, 50, { points: [{ x: 101 * 256 + 255, y: 0xfde68a }, { x: 0, y: -102 }] });
  const sized = [note, shape, turned, title, plain, drawing, line, half, card, image, table, last];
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
  await redoReady(page);
  await canvas.press('Control+Shift+z');
  await expectObjects(page, board, larger);

  // Aucune lettre ne passe sous 8 : la plus petite, celle du tableau (15, agrandie à 22,5), arrête toute la sélection.
  await pullCorner(page, canvas, { x: 300, y: 250 }, -580, -430);
  const smallest = larger.slice(0, -1).map(scaledFrom(-300, -200, 8 / 22.5));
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

test('texts, turned or not, and a drawing leave the area they outgrow, and come back in one undo', async ({ page }) => {
  await registerByApi(page, 'Anne Débord');
  const area = make('frame', 'Zone', -300, -200, 400, 300);
  const inside = [make('text', 'Texte', -280, -180, 100, 28, { fontSize: 20, frameParentId: area.id }),
    make('text', 'Penché', -230, -130, 60, 24, { fontSize: 20, rotation: 15, rotationActive: true, frameParentId: area.id }),
    make('pen', '', -120, -120, 60, 40, { points: [{ x: 0, y: 0 }, { x: 60, y: 40 }], frameParentId: area.id })];
  const board = await boardWith(page, [area, ...inside]);
  const canvas = await openBoard(page, board);
  await chooseWithin(page, canvas, { x: -290, y: -190 }, { x: -50, y: -70 });

  // L’ensemble mesure 220 × 100. Agrandi quatre fois, chacun dépasse la zone.
  await pullCorner(page, canvas, { x: -60, y: -80 }, 660, 300);
  await expectObjects(page, board, [area, ...inside.map(scaledFrom(-280, -180, 4)).map(object => ({ ...object, frameParentId: null }))]);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, [area, ...inside]);
});

test('a folded branch follows the group that holds it', async ({ page }) => {
  await registerByApi(page, 'Anne Pliée');
  const groupId = randomUUID();
  const node = (text, x, y, parent) => make('rect', text, x, y, 120, 50, { shape: 'rounded-rectangle', mindMapParentId: parent?.id ?? null, groupId });
  const root = node('Racine', -300, -100);
  const branch = node('Branche', -100, -100, root);
  const leaf = node('Feuille', 100, 40, branch);
  const board = await boardWith(page, [root, branch, leaf]);
  const canvas = await openBoard(page, board);
  await selectFromSearch(page, /^Branche/u, { properties: true });
  await page.getByRole('button', { name: 'Replier la branche', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Déplier la branche (1 nœud masqué)', exact: true })).toBeVisible();
  await canvas.press('Control+a');
  await expect(page.getByText('2 objets', { exact: true })).toBeVisible();
  // Le cadre entoure les deux nœuds visibles, de (-300, -100) à (20, -50) : son milieu commande aussi le nœud replié.
  await canvas.press('Control+Alt+Shift+Equal');
  await expectObjects(page, board, [root, branch, leaf].map(scaledFrom(-140, -75, keyStep)));
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, [root, branch, leaf]);
});

test('a line held by one end keeps the area it is drawn in', async ({ page }) => {
  await registerByApi(page, 'Anne Ligne');
  const area = make('frame', 'Zone', -300, -200, 400, 300);
  const note = make('sticky', 'Départ', -280, -180, 60, 60, { frameParentId: area.id });
  // Tracée quand la note était loin de là : sa place enregistrée sort de la zone, pas ce qu’on voit.
  const line = make('connector', '', -100, 0, 630, 430, { points: [{ x: 630, y: 430 }, { x: 0, y: 0 }], fromId: note.id, frameParentId: area.id });
  const last = make('rect', 'Fin', -110, -10, 40, 40, { frameParentId: area.id });
  const board = await boardWith(page, [area, note, line, last]);
  const canvas = await openBoard(page, board);
  await chooseWithin(page, canvas, { x: -290, y: -190 }, { x: -60, y: 40 });
  await pullCorner(page, canvas, { x: -70, y: 30 }, 21, 21);
  await expectObjects(page, board, [area, ...[note, line, last].map(scaledFrom(-280, -180, 1.1))]);
});

test('a scale made during a cut keeps what others did meanwhile, and the rest comes back', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Coupure');
  const [note, shape, title, gone] = [make('sticky', 'Note', -300, -200, 120, 100), make('rect', 'Forme', -100, -180, 160, 90),
    make('text', 'Titre', -100, 20, 100, 28, { fontSize: 20 }), make('rect', 'Partie', -20, 40, 120, 60)];
  const kept = [note, shape, title];
  const board = await boardWith(page, [...kept, gone]);
  const live = await cuttableLive(page);
  const canvas = await openBoard(page, board);
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    await grantByApi(page, board, await registerByApi(member, 'Bruno Ailleurs'), 'editor');
    await member.goto('/');
    await canvas.press('Control+a');
    await expect(several(page)).toBeVisible();
    live.cut();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await pullCorner(page, canvas, { x: 100, y: 100 }, 200, 150);
    await writeAs(member, board, { kind: 'update', objectId: shape.id, patch: { w: 300, fill: '#fde68a' } });
    await writeAs(member, board, { kind: 'delete', objectId: gone.id });
    live.restore();
    await expect(page.locator('#connection-status')).toHaveText('En direct', { timeout: 20_000 });
    // Le reste s’agrandit ; la forme garde la taille et la couleur que l’autre personne lui a données entre-temps, et la page le dit.
    const theirs = { ...shape, w: 300 };
    await expectObjects(page, board, [note, shape, title].map(object => object === shape ? theirs : scaledFrom(-300, -200, 1.5)(object)));
    await expect(page.getByText('Cet objet a changé depuis votre geste', { exact: false })).toBeVisible();
    const { objects } = await (await page.request.get(`/api/boards/${board}`)).json();
    expect([objects.length, objects.find(({ id }) => id === shape.id).fill]).toEqual([3, '#fde68a']);
    await undoReady(page);
    await canvas.press('Control+z');
    await expectObjects(page, board, [note, theirs, title]);
  } finally { await context.close(); }
});

test('the keyboard stops at the edge of a bounded canvas', async ({ page }) => {
  await registerByApi(page, 'Anne Limite');
  const objects = [make('sticky', 'Gauche', -300, -80, 160, 160), make('rect', 'Droite', 100, -80, 160, 160)];
  const board = await boardWith(page, objects);
  const { draftScope } = await (await page.request.get(`/api/boards/${board}`)).json();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  expect((await page.request.patch(`/api/boards/${board}/appearance/canvas-bounds`, { headers: { 'X-Canevif-Account': user.id },
    data: { draftScope, expectedVersion: 0, bounds: { width: 640, height: 640 } } })).status()).toBe(200);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  await canvas.press('Control+Alt+Shift+Equal');
  // Le milieu est à -20 et le bord gauche à -320 : la sélection, large de 560, s’arrête à 600.
  const stopped = objects.map(scaledFrom(-20, 0, 600 / 560));
  await expectObjects(page, board, stopped);
  await canvas.press('Control+Alt+Shift+Equal');
  await canvas.press('Control+Alt+Shift+Minus');
  await expectObjects(page, board, stopped.map(scaledFrom(-20, 0, 1 / keyStep)));
});

test('an area scales with its content and what is chosen beside it, undone in one step', async ({ page }) => {
  await registerByApi(page, 'Anne Zone');
  const area = make('frame', 'Zone', -300, -100, 300, 200);
  const inner = make('frame', 'Dedans', -160, -80, 140, 120, { frameParentId: area.id });
  const inside = [make('sticky', 'Post-it', -280, -60, 80, 80, { frameParentId: area.id }),
    make('text', 'Titre', -140, -40, 80, 28, { fontSize: 20, frameParentId: inner.id }),
    make('pen', '', -280, 40, 60, 40, { points: [{ x: 0, y: 0 }, { x: 60, y: 40 }], frameParentId: area.id })];
  const beside = make('rect', 'Voisine', 40, -60, 60, 60);
  const objects = [area, inner, ...inside, beside];
  const board = await boardWith(page, objects);
  const canvas = await openBoard(page, board);
  await canvas.press('Control+a');
  await expect(several(page)).toBeVisible();
  await pullCorner(page, canvas, { x: 100, y: 100 }, 100, 50);
  const larger = objects.map(scaledFrom(-300, -100, 1.25));
  await expectObjects(page, board, larger);
  // Réduite, la sélection laisse la forme voisine hors de la zone, même là où la zone s’étendait avant.
  await pullCorner(page, canvas, { x: 200, y: 150 }, -300, -150);
  const smaller = larger.map(scaledFrom(-300, -100, 0.4));
  await expectObjects(page, board, smaller);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, larger);
  await undoReady(page);
  await canvas.press('Control+z');
  await expectObjects(page, board, objects);
});

test('an area with locked content or a locked object in the selection leaves no shared handle', async ({ page }) => {
  await registerByApi(page, 'Anne Limite');
  const note = make('sticky', 'Post-it', -300, -100, 120, 100);
  const locked = make('rect', 'Fixe', -100, -100, 120, 100, { locked: true });
  const area = make('frame', 'Zone', 120, -100, 200, 160);
  const held = make('rect', 'Tenu', 160, -60, 60, 40, { locked: true, frameParentId: area.id });
  const shape = make('rect', 'Libre', -300, 120, 120, 100);
  const board = await boardWith(page, [note, locked, area, held, shape]);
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
