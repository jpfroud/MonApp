import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { frameBox } from '../../server/frame-appearance.mjs';
import { armTool, contextCommand, createBoardByApi, expectBoardFocused, expectedDownloadFilename, grantByApi, openBoardHistory, openBoardSearch, registerByApi, searchChoice, showObjectProperties, undoReady } from './support.mjs';
import { announced } from './announcement-support.mjs';
import { announcedKeys, shortcutsPanel } from './shortcuts-support.mjs';

const boardActions = page => page.getByRole('menu', { name: 'Actions du tableau', exact: true });
const objectActions = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const action = (menu, name) => menu.getByRole('menuitem', { name, exact: true });

async function closeMenu(menu) {
  await menu.page().keyboard.press('Escape');
  // Un sous-menu ouvert se referme avant le menu.
  if (await menu.isVisible()) await menu.page().keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}

async function openShortcuts(page) {
  await page.getByRole('button', { name: 'Aide', exact: true }).click();
  await action(page.getByRole('menu', { name: 'Aide', exact: true }), 'Raccourcis clavier').click();
}

/** Vue qui place un point au milieu de la surface laissée libre par les barres et le volet. */
async function freeCenter(canvas, point, zoom = 1) {
  const shift = await canvas.evaluate(element => {
    const surface = element.getBoundingClientRect();
    const box = selector => {
      const bounds = document.querySelector(selector)?.getBoundingClientRect();
      return bounds?.width && bounds.height ? bounds : undefined;
    };
    const left = Math.ceil((box('.board-toolbar')?.right ?? surface.left) - surface.left);
    const right = Math.ceil(surface.right - (box('.side-panel-column')?.left ?? surface.right));
    const top = (box('.board-header')?.bottom ?? surface.top) - surface.top;
    const bottom = surface.bottom - (box('.board-bottom')?.top ?? surface.bottom);
    return { x: (left - right) / 2, y: (top - bottom) / 2 };
  });
  return { x: point.x - shift.x / zoom, y: point.y - shift.y / zoom };
}

test('revoking editing restores focus to an action still available in the open menu', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const email = await registerByApi(editor, 'Lou Recette');
    await registerByApi(page, 'Camille Accès');
    const boardId = await makeBoard(page, 'Droits du menu', [rectangle('Objet à droite de la vue', 40)]);
    await grantByApi(page, boardId, email, 'editor');
    const { canvas, view } = await openBoard(editor, boardId);
    await rightAt(canvas, view(), { x: 120, y: 0 });

    const menu = objectActions(editor);
    await action(menu, 'Dupliquer').focus();
    await expect(action(menu, 'Dupliquer')).toBeFocused();
    await grantByApi(page, boardId, email, 'viewer');
    await expect(action(menu, 'Dupliquer')).toHaveCount(0);
    await expect(action(menu, 'Informations')).toBeFocused();
    await expect(await contextCommand(menu, 'Propriétés')).toBeEnabled();
    await closeMenu(menu);
    await expect(canvas).toBeFocused();
  } finally { await editorContext.close(); }
});

test('object actions put editing first and group or ungroup in one reversible step', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const email = await registerByApi(editor, 'Lou Recette Groupe');
    await registerByApi(page, 'Camille Menu');
    const note = { ...rectangle('Proposition', -225), type: 'sticky' };
    delete note.shape;
    const shape = rectangle('Repère', 36);
    const boardId = await makeBoard(page, 'Actions sur un groupe', [note, shape]);
    await grantByApi(page, boardId, email, 'editor');
    const { canvas, view } = await openBoard(editor, boardId);
    const menu = objectActions(editor);
    const items = menu.getByRole('menuitem');
    const organization = menu.getByRole('menu', { name: 'Organiser', exact: true }).getByRole('menuitem');
    const notePoint = { x: -145, y: -7 };
    function groupIds() {
      return snapshot(page, boardId).then(({ objects }) => objects.map(object => object.groupId ?? null));
    }
    const before = await snapshot(page, boardId);
    await rightAt(canvas, view(), notePoint);
    await expect(items).toHaveText(['Informations', 'Copier le lien', 'Ajouter du contenu', 'Organiser', 'Verrouiller', 'Modifier le texte',
      'Passer au croquis', 'Dupliquer', 'Copier', 'Télécharger', 'Ajouter à', 'Vider le contenu', 'Supprimer']);
    // Au clic droit, aucune ligne n’est encadrée ; la première flèche choisit la première.
    await expect(menu).toBeFocused();
    await editor.keyboard.press('ArrowDown');
    await expect(items.first()).toBeFocused();
    await editor.keyboard.press('ArrowDown');
    await expect(action(menu, 'Copier le lien')).toBeFocused();
    await editor.keyboard.press('End');
    await expect(action(menu, 'Supprimer')).toBeFocused();
    await expect(action(menu, 'Supprimer')).toHaveClass('board-context-menu__danger');
    await editor.keyboard.press('Escape');
    await expectBoardFocused(editor);

    await canvas.press('Control+a');
    await rightAt(canvas, view(), notePoint);
    await expect(action(menu, 'Dupliquer')).toBeVisible();
    await contextCommand(menu, 'Grouper');
    await expect(organization).toHaveText(['Mettre au premier plan', 'Mettre à l’arrière-plan', 'Grouper', 'Rotation de la sélection', 'Zoomer sur la sélection']);
    await action(menu, 'Grouper').press('Enter');
    await expect(menu).toHaveCount(0);
    await expect(canvas).toBeFocused();
    await expect.poll(groupIds).toEqual([expect.any(String), expect.any(String)]);
    const [groupId, otherGroupId] = await groupIds();
    expect(groupId).toBe(otherGroupId);
    expect((await snapshot(page, boardId)).revision).toBe(before.revision + 2);

    await rightAt(canvas, view(), notePoint);
    await contextCommand(menu, 'Dissocier');
    await expect(organization).toHaveText(['Mettre au premier plan', 'Mettre à l’arrière-plan', 'Dissocier', 'Rotation de la sélection', 'Entrer dans le groupe', 'Zoomer sur la sélection']);
    await action(menu, 'Dissocier').click();
    await expect.poll(groupIds).toEqual([null, null]);
    const undo = editor.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
    await undo.click();
    await expect.poll(groupIds).toEqual([groupId, groupId]);
    await undo.click();
    await expect.poll(groupIds).toEqual([null, null]);

    // A live permission change removes both commands from the already open menu.
    await rightAt(canvas, view(), notePoint);
    await expect(await contextCommand(menu, 'Grouper')).toBeVisible();
    await action(menu, 'Grouper').focus();
    const confirmed = await snapshot(page, boardId);
    await grantByApi(page, boardId, email, 'viewer');
    await expect(action(menu, 'Grouper')).toHaveCount(0);
    await expect(action(menu, 'Dissocier')).toHaveCount(0);
    await expect(menu.locator('[role="menuitem"]:focus')).toHaveCount(1);
    await expect(organization).toHaveText(['Zoomer sur la sélection']);
    await expect(await contextCommand(menu, 'Propriétés')).toBeEnabled();
    await expect(action(menu, 'Dupliquer')).toHaveCount(0);
    expect(await snapshot(page, boardId)).toEqual(confirmed);
  } finally { await editorContext.close(); }
});

for (const command of ['Grouper', 'Dissocier']) {
  test(`an open menu drops ${command} after a remote removal and restoration`, async ({ page, browser, baseURL }) => {
    const editorContext = await browser.newContext({ baseURL });
    try {
      const editor = await editorContext.newPage();
      const email = await registerByApi(editor, 'Lou Recette Groupe');
      await registerByApi(page, 'Anne Recette Groupe');
      const group = command === 'Dissocier' ? { groupId: randomUUID() } : {};
      const first = { ...rectangle('Première forme', -230), ...group };
      const removed = rectangle('Forme retirée', 0);
      const last = { ...rectangle('Dernière forme', 225), ...group };
      const boardId = await makeBoard(page, 'Sélection du menu', [first, removed, last]);
      await grantByApi(page, boardId, email, 'editor');
      const ownerBoard = await openBoard(page, boardId);
      const editorBoard = await openBoard(editor, boardId);
      const menu = objectActions(page);
      const ownerPoint = { x: -145, y: -7 };
      const before = await snapshot(page, boardId);
      await openBoardHistory(page);
      const observedRevision = revision => page.locator(`.revision-label[data-revision="${revision}"]`);
      await expect(observedRevision(before.revision)).toBeVisible();
      await ownerBoard.canvas.press('Control+a');
      await rightAt(ownerBoard.canvas, ownerBoard.view(), ownerPoint);
      await expect(await contextCommand(menu, command)).toBeVisible();

      await editorBoard.canvas.click({ position: await positionAt(editorBoard.canvas, editorBoard.view(), { x: 82, y: -7 }) });
      await editorBoard.canvas.press('Delete');
      await expect(observedRevision(before.revision + 1)).toBeVisible();
      await expect(menu).toBeVisible();
      await expect(await contextCommand(menu, 'Grouper')).toHaveCount(0);
      await expect(await contextCommand(menu, 'Dissocier')).toHaveCount(0);
      expect(ownerBoard.writes).toEqual([]);
      const deleted = await snapshot(page, boardId);
      expect(deleted).toEqual({ revision: before.revision + 1, objects: before.objects.filter(object => object.id !== removed.id) });

      await editor.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
      await expect(observedRevision(deleted.revision + 1)).toBeVisible();
      await expect(menu).toBeVisible();
      await expect(await contextCommand(menu, 'Grouper')).toHaveCount(0);
      await expect(await contextCommand(menu, 'Dissocier')).toHaveCount(0);
      expect(ownerBoard.writes).toEqual([]);
      const restored = await snapshot(page, boardId);
      expect(restored.revision).toBe(deleted.revision + 1);
      expect(restored.objects).toEqual(expect.arrayContaining(before.objects));

      await closeMenu(menu);
      await ownerBoard.canvas.press('Control+a');
      await rightAt(ownerBoard.canvas, ownerBoard.view(), ownerPoint);
      await (await contextCommand(menu, command)).click();
      await expect(observedRevision(restored.revision + (command === 'Grouper' ? 3 : 2))).toBeVisible();
      const after = await snapshot(page, boardId);
      const groupIds = new Set(after.objects.map(object => object.groupId ?? null));
      expect([...groupIds]).toEqual([command === 'Grouper' ? expect.any(String) : null]);
    } finally { await editorContext.close(); }
  });
}

test('object actions omit grouping for locked and grid-managed selections, not for a rotated one', async ({ page }) => {
  await registerByApi(page, 'Anne Disposition');
  const first = rectangle('Repère libre', -250);
  const locked = { ...rectangle('Repère verrouillé', -52), locked: true };
  const rotated = { ...rectangle('Repère tourné', 154), rotation: 20, rotationActive: true };
  const boardId = await makeBoard(page, 'Éligibilité au groupement', [first, locked, rotated]);
  const { canvas, view, writes } = await openBoard(page, boardId);
  const initialView = view();
  await rightAt(canvas, initialView, { x: -220, y: 120 });
  await (await contextCommand(boardActions(page), 'Ajouter une zone en grille')).click();
  await expect.poll(async () => (await snapshot(page, boardId)).objects.some(object => object.gridArea)).toBe(true);
  // La grille se pose sous le pointeur : la vue reste où elle est.
  expect(view()).toEqual(initialView);
  const menu = objectActions(page);
  const initial = await snapshot(page, boardId);
  const initialWrites = writes.length;
  const firstPoint = { x: -170, y: -7 };
  for (const [point, groups] of [[{ x: 25, y: -7 }, 0], [{ x: 233, y: -7 }, 1], [{ x: -8, y: 160 }, 0]]) {
    await canvas.click({ position: await positionAt(canvas, view(), firstPoint) });
    await canvas.click({ modifiers: ['Shift'], position: await positionAt(canvas, view(), point) });
    await rightAt(canvas, view(), firstPoint);
    await expect(action(menu, 'Dupliquer')).toBeVisible();
    await expect(await contextCommand(menu, 'Ajouter un commentaire')).toHaveCount(0);
    await expect(await contextCommand(menu, 'Zoomer sur la sélection')).toBeVisible();
    await expect(action(menu, 'Grouper')).toHaveCount(groups);
    await expect(action(menu, 'Dissocier')).toHaveCount(0);
    await closeMenu(menu);
  }
  expect(writes).toHaveLength(initialWrites);
  expect(await snapshot(page, boardId)).toEqual(initial);
});

test('a clipboard read started on the canvas is discarded after leaving that editing context', async ({ page }) => {
  await registerByApi(page, 'Camille Presse-papiers');
  const boardId = await makeBoard(page, 'Collage différé');
  const { canvas, view } = await openBoard(page, boardId);
  await page.evaluate(() => {
    let begin;
    let complete;
    window.deferredBoardPaste = {
      started: new Promise(resolve => { begin = resolve; }),
      release: () => complete([{
        types: ['text/plain'],
        getType: () => new Blob(['Texte du collage différé'], { type: 'text/plain' }),
      }]),
    };
    Object.defineProperty(navigator.clipboard, 'read', {
      configurable: true,
      value: () => new Promise(resolve => { complete = resolve; begin(); }),
    });
  });
  await rightAt(canvas, view(), { x: -180, y: -120 });
  await action(boardActions(page), 'Coller ici').click();
  await page.evaluate(() => window.deferredBoardPaste.started);

  await page.getByRole('button', { name: 'Partager', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /^Partager « /u });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate(async () => {
    window.deferredBoardPaste.release();
    await new Promise(resolve => requestAnimationFrame(resolve));
  });

  await rightAt(canvas, view(), { x: 0, y: 20 });
  await (await contextCommand(boardActions(page), 'Ajouter un post-it')).click();
  const editor = page.getByTestId('canvas-text-editor');
  await editor.fill('Note créée après le retour au tableau');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toMatchObject([
    { type: 'sticky', text: 'Note créée après le retour au tableau' },
  ]);
});

test('adds free and grid areas at the canvas context point while keeping the reader menu read-only', async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 } });
  try {
    await page.setViewportSize({ width: 1300, height: 840 });
    const reader = await guest.newPage();
    const [email] = await Promise.all([registerByApi(reader, 'Camille Lecture'), registerByApi(page, 'Anne Zones')]);
    const boardId = await makeBoard(page, 'Création de zones');
    await grantByApi(page, boardId, email, 'viewer');
    const [editorBoard, readerBoard] = await Promise.all([openBoard(page, boardId), openBoard(reader, boardId)]);
    const baseline = await snapshot(page, boardId);
    const points = [{ x: -380, y: -210 }, { x: 400, y: 170 }];
    const labels = ['Ajouter une zone', 'Ajouter une zone en grille'];
    async function frameAt(title) {
      return (await snapshot(reader, boardId)).objects.find(object => object.type === 'frame' && object.text === title);
    }
    await rightAt(editorBoard.canvas, editorBoard.view(), points[0]);
    await (await contextCommand(boardActions(page), labels[0])).press('Enter');
    await expect.poll(() => frameAt('Zone')).toMatchObject({ w: 750, h: 635 });
    const free = await frameAt('Zone');
    expect(Math.abs(free.x - points[0].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(free.y - points[0].y)).toBeLessThanOrEqual(1);
    expect(free.gridArea).toBeUndefined();

    await rightAt(editorBoard.canvas, editorBoard.view(), points[1]);
    await (await contextCommand(boardActions(page), labels[1])).click();
    await expect.poll(() => frameAt('Zone en grille')).toMatchObject({ w: 420, h: 80, gridArea: { version: 1, noteIds: [] } });
    const grid = await frameAt('Zone en grille');
    expect(Math.abs(grid.x - points[1].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(frameBox(grid).y - points[1].y)).toBeLessThanOrEqual(1);

    const confirmed = await snapshot(reader, boardId);
    expect(confirmed.revision).toBe(baseline.revision + 2);
    await rightAt(readerBoard.canvas, readerBoard.view(), { x: -420, y: 205 });
    const readonly = boardActions(reader);
    await expect(readonly).toBeVisible();
    for (const label of labels) await expect(await contextCommand(readonly, label)).toHaveCount(0);
    expect(await snapshot(reader, boardId)).toEqual(confirmed);
  } finally { await guest.close(); }
});

test('background area commands require the entire rectangle inside a fixed canvas', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 738 });
  await registerByApi(page, 'Anne Zones bornées');
  const boardId = await makeBoard(page, 'Zones et limites');
  const path = '/api/boards/' + boardId;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(path)).json();
  const bounds = { width: 1100, height: 600 };
  const bounded = await page.request.patch(path + '/appearance/canvas-bounds', {
    headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds, draftScope },
  });
  expect(bounded.status()).toBe(200);
  const { canvas, view } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  const options = [
    { label: 'Ajouter une zone', title: 'Zone', x: -440, y: -260, w: 425, h: 360,
      error: 'Choisissez un point dans la zone visible pour ajouter la zone libre.' },
    { label: 'Ajouter une zone en grille', title: 'Zone en grille', x: 75, y: 140, w: 420, h: 80,
      error: 'Choisissez un emplacement où toute la zone en grille tient dans le canevas.' },
  ];
  for (const { label, error } of options) {
    await rightAt(canvas, view(), { x: 300, y: -200 });
    await (await contextCommand(boardActions(page), label)).click();
    await expect(page.getByText(error, { exact: true })).toBeVisible();
    expect(await snapshot(page, boardId)).toEqual(before);
  }
  for (const { label, title, x, y, w, h } of options) {
    await rightAt(canvas, view(), { x, y });
    await (await contextCommand(boardActions(page), label)).click();
    const placed = async () => (await snapshot(page, boardId)).objects.find(object => object.type === 'frame' && object.text === title);
    await expect.poll(placed).toMatchObject({ w, h });
    const object = await placed();
    expect(Math.abs(object.x - x)).toBeLessThanOrEqual(1);
    expect(Math.abs(frameBox(object).y - y)).toBeLessThanOrEqual(1);
    expect(object.x + object.w).toBeLessThanOrEqual(bounds.width / 2);
    expect(object.y + object.h).toBeLessThanOrEqual(bounds.height / 2);
  }
  expect((await snapshot(page, boardId)).revision).toBe(before.revision + options.length);
});

function rectangle(text, x) {
  return { id: randomUUID(), type: 'rect', shape: 'rectangle', x, y: -70, w: 165, h: 128, text };
}

async function makeBoard(page, name, objects = []) {
  let boardId;
  if (objects.length) {
    const imported = await page.request.post('/api/boards/import', { data: { name, objects } });
    expect(imported.status()).toBe(201);
    boardId = (await imported.json()).board.id;
  } else boardId = await createBoardByApi(page, name);
  const response = await page.request.put(`/api/boards/${boardId}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(response.status()).toBe(200);
  return boardId;
}

async function snapshot(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function openBoard(page, boardId) {
  const views = [];
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') views.push(frame.view);
      if (frame.type === 'op' || frame.type.startsWith('op-batch')) writes.push(frame.type);
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
  return { canvas: page.getByTestId('board-canvas'), view: () => views.at(-1), writes };
}

async function positionAt(canvas, view, point) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  return { x: Math.round(box.width / 2 + (point.x - view.x) * view.zoom), y: Math.round(box.height / 2 + (point.y - view.y) * view.zoom) };
}

async function rightAt(canvas, view, point) {
  await canvas.click({ button: 'right', position: await positionAt(canvas, view, point) });
}

test('Shift constrains a standalone line or arrow without moving its starting point', async ({ page }) => {
  await registerByApi(page, 'Anne Tracé');
  const boardId = await makeBoard(page, 'Angles des lignes');
  const { canvas, view } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  const palette = page.getByRole('dialog', { name: 'Actions', exact: true });
  const start = { x: -180, y: -108 };
  const end = { x: -58, y: -84 };
  async function draw(label, from, to, modifier) {
    await canvas.press('Control+k');
    await palette.getByRole('searchbox', { name: 'Rechercher une action', exact: true }).fill(label);
    await palette.getByRole('button', { name: label, exact: true }).click();
    const board = await canvas.boundingBox();
    const a = await positionAt(canvas, view(), from);
    const b = await positionAt(canvas, view(), to);
    await page.mouse.move(board.x + a.x, board.y + a.y);
    await page.mouse.down();
    await page.mouse.move(board.x + b.x, board.y + b.y, { steps: 4 });
    await modifier();
    await page.mouse.up();
    await page.keyboard.up('Shift');
  }

  await draw('Ligne', start, end, async () => {
    await page.keyboard.down('Shift');
    expect(await snapshot(page, boardId)).toEqual(before);
  });
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(1);
  const line = (await snapshot(page, boardId)).objects[0];
  expect(line).toMatchObject({ type: 'line', h: 0 });
  expect(Math.abs(line.x + line.points[0].x - start.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(line.y + line.points[0].y - start.y)).toBeLessThanOrEqual(1);
  expect(line.points[1].y).toBe(line.points[0].y);

  await draw('Flèche', { x: -30, y: -35 }, { x: 65, y: 31 }, () => page.keyboard.down('Shift'));
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(2);
  const arrow = (await snapshot(page, boardId)).objects.find(object => object.type === 'arrow');
  expect(arrow.w).toBeCloseTo(arrow.h, 7);

  await draw('Ligne', { x: -190, y: 60 }, { x: -72, y: 81 }, async () => {
    await page.keyboard.down('Shift');
    await page.keyboard.up('Shift');
  });
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(3);
  const free = (await snapshot(page, boardId)).objects.find(object => object.type === 'line' && object.id !== line.id);
  expect(free.h).toBeCloseTo(21, 0);
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(2);
});

test('a letter finds and cycles matching context actions without invoking them', async ({ page }) => {
  await registerByApi(page, 'Anne Menus');
  const object = rectangle('Repère du menu', -80);
  const boardId = await makeBoard(page, 'Parcourir les commandes du canevas', [object]);
  const { canvas, view, writes } = await openBoard(page, boardId);
  const initial = await snapshot(page, boardId);
  await rightAt(canvas, view(), { x: 0, y: 0 });
  const selection = objectActions(page);
  const labels = await selection.getByRole('menuitem').allTextContents();
  const matches = labels.map(label => label.trim()).filter(label => label.startsWith('C'));
  expect(matches.length).toBeGreaterThan(1);
  const focused = selection.locator('[role="menuitem"]:focus');
  await expect(focused).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  const previous = (await focused.textContent()).trim();
  const ordered = [...matches.slice(matches.indexOf(previous) + 1), ...matches.slice(0, matches.indexOf(previous) + 1)];
  for (const [index, label] of [...ordered, ordered[0]].entries()) {
    await page.keyboard.press(index === 0 ? 'Shift+C' : 'c');
    await expect(focused).toHaveText(label);
  }
  await page.keyboard.press('Escape');
  await expect(selection).toHaveCount(0);
  await expectBoardFocused(page);
  expect(await snapshot(page, boardId)).toEqual(initial);
  expect(writes).toEqual([]);
});

test('a layer step between adjacent numeric ranks preserves locked neighbors and exact values on undo and redo', async ({ page }) => {
  await registerByApi(page, 'Anne Précision');
  const upper = 1 + Number.EPSILON;
  const objects = [...'ABCD'].map((name, i) => ({
    ...rectangle(name, i * 185 - 365), layer: i === 3 ? upper : 1, locked: i === 1 || i === 3,
  }));
  const boardId = await makeBoard(page, 'Rangs proches', objects);
  const { canvas, view } = await openBoard(page, boardId);
  const initial = await snapshot(page, boardId);
  expect(initial.objects.map(item => item.layer)).toEqual([1, 1, 1, upper]);
  const after = initial.objects.map(object => object.locked ? object : { ...object, layer: upper });
  const scene = () => snapshot(page, boardId);
  await rightAt(canvas, view(), { x: -285, y: 0 });
  await (await contextCommand(objectActions(page), 'Avancer d’un niveau')).click();
  await expect.poll(scene).toEqual({ revision: initial.revision + 2, objects: after });
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(scene).toEqual({ revision: initial.revision + 4, objects: initial.objects });
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(scene).toEqual({ revision: initial.revision + 6, objects: after });
});

test('a pending layer step keeps the properties buttons in place when only the neighbor changes', async ({ page }) => {
  await registerByApi(page, 'Anne Calques');
  const objects = [...'ABCD'].map((name, i) => ({ ...rectangle(name, i * 185 - 365), layer: 0 }));
  const boardId = await makeBoard(page, 'Accusé de changement de niveau', objects);
  const initial = await snapshot(page, boardId);
  const batches = [];
  let release;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${boardId}/live`, client => {
    const server = client.connectToServer();
    client.onMessage(wire => {
      const command = JSON.parse(String(wire));
      if (command.type.startsWith('op-batch')) batches.push(command);
      server.send(wire);
    });
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const first = batches[0]?.operations[0]?.id;
      if (first && (message.op?.id === first || message.operations?.some(item => item.op.id === first))) {
        release = () => client.send(wire);
      } else client.send(wire);
    });
  });
  const { canvas, view } = await openBoard(page, boardId);
  await rightAt(canvas, view(), { x: -285, y: 0 });
  await (await contextCommand(objectActions(page), 'Propriétés')).click();
  const properties = await showObjectProperties(page, 'Disposition');
  const order = properties.getByRole('group', { name: 'Ordre des calques' });
  const advance = order.getByRole('button', { name: 'Avancer d’un niveau' });
  await advance.scrollIntoViewIfNeeded();
  const box = await advance.boundingBox();
  const clickAgain = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await clickAgain();
  await expect.poll(() => Boolean(release)).toBe(true);
  expect(batches[0].operations.map(op => op.objectId)).toEqual([objects[1].id]);
  await clickAgain();
  await expect(order.getByRole('button')).toHaveCount(4);
  await expect(advance).toBeEnabled();
  expect(await advance.boundingBox()).toEqual(box);
  await canvas.press('Control+]');
  expect(batches).toHaveLength(1);
  // Le second niveau, puis le premier plan, partent dans cet ordre après l’accusé du premier.
  release();
  await expect.poll(() => batches.length).toBe(3);
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  expect(batches[1].type).toBe('op-batch-layer-step');
  const changed = await snapshot(page, boardId);
  expect(changed.revision).toBe(initial.revision + batches.reduce((total, batch) => total + batch.operations.length, 0));
  expect(changed.objects.sort((a, b) => a.layer - b.layer).map(object => object.text).join('')).toBe('BCDA');
});

test('a single layer step preserves ties through properties, undo, redo and a concurrent edit', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Ordre'), registerByApi(peer, 'Luc Ordre')]);
    const objects = [...'ABCD'].map((name, i) => ({ ...rectangle(name, i * 185 - 365), layer: 0 }));
    const boardId = await makeBoard(page, 'Déplacement d’un niveau', objects);
    await grantByApi(page, boardId, email, 'editor');
    const [{ canvas, view, writes }, other] = await Promise.all([openBoard(page, boardId), openBoard(peer, boardId)]);
    const initial = await snapshot(page, boardId);
    const order = async () => {
      const current = await snapshot(page, boardId);
      return current.objects.sort((a, b) => a.layer - b.layer).map(object => object.text).join('');
    };
    const point = { x: -100, y: 0 };
    const button = name => page.getByRole('button', { name, exact: true });
    const undo = button('Annuler (Ctrl+Z)');
    await rightAt(canvas, view(), point);
    await (await contextCommand(objectActions(page), 'Avancer d’un niveau')).click();
    await expect.poll(order).toBe('ACBD');
    const moved = await snapshot(page, boardId);
    expect(moved.revision).toBe(initial.revision + 2);
    await undo.click();
    await expect.poll(async () => (await snapshot(page, boardId)).objects).toEqual(initial.objects);
    await button('Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await snapshot(page, boardId)).objects).toEqual(moved.objects);
    await rightAt(canvas, view(), point);
    await (await contextCommand(objectActions(page), 'Propriétés')).click();
    await showObjectProperties(page, 'Disposition');
    await button('Reculer d’un niveau').click();
    await expect.poll(order).toBe('ABCD');
    await undo.click();
    await expect.poll(order).toBe('ACBD');

    await other.canvas.click({ position: await positionAt(other.canvas, other.view(), point) });
    await other.canvas.press('Control+]');
    await expect.poll(order).toBe('ACDB');
    await expect(button('Avancer d’un niveau')).toBeDisabled();
    const changed = await snapshot(page, boardId);
    await undo.click();
    await expect(page.getByText('L’ordre des objets a changé. La dernière version confirmée reste en place.', { exact: true })).toBeVisible();
    expect(await snapshot(page, boardId)).toEqual(changed);
    expect(writes).toEqual(Array(5).fill('op-batch-layer-step'));
  } finally { await context.close(); }
});

test('layer shortcuts reorder a focused canvas selection and leave viewers and text fields alone', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Calques'), registerByApi(reader, 'Lecture Calques')]);
    const rear = { ...rectangle('Calque du fond', -152), layer: -3 };
    const moved = { ...rectangle('Calque mobile', -72), layer: 1 };
    const front = { ...rectangle('Calque supérieur', 58), layer: 7 };
    const boardId = await makeBoard(page, 'Calques au clavier', [rear, moved, front]);
    await grantByApi(page, boardId, email, 'viewer');
    const [editorBoard, readerBoard] = await Promise.all([openBoard(page, boardId), openBoard(reader, boardId)]);
    const focusSelection = async ({ canvas, view }) => {
      await canvas.click({ position: await positionAt(canvas, view(), { x: 0, y: 0 }) });
      await expectBoardFocused(canvas.page());
    };
    const layer = async () => (await snapshot(page, boardId)).objects.find(object => object.id === moved.id).layer;
    const initial = await snapshot(page, boardId);
    await focusSelection(readerBoard);
    await readerBoard.canvas.press('Shift+F10');
    await expect(objectActions(reader)).toBeVisible();
    await expect(await contextCommand(objectActions(reader), 'Avancer d’un niveau')).toHaveCount(0);
    await expect(await contextCommand(objectActions(reader), 'Reculer d’un niveau')).toHaveCount(0);
    await closeMenu(objectActions(reader));
    await readerBoard.canvas.press('Control+]');
    await readerBoard.canvas.press('Control+[');
    expect(await snapshot(page, boardId)).toEqual(initial);
    expect(readerBoard.writes).toEqual([]);

    await focusSelection(editorBoard);
    await editorBoard.canvas.press('Control+]');
    await expect.poll(layer).toBeGreaterThan(front.layer);
    await editorBoard.canvas.press('Control+[');
    await expect.poll(layer).toBeLessThan(rear.layer);
    await expectBoardFocused(page);
    await undoReady(page);
    await editorBoard.canvas.press('Control+z');
    await expect.poll(layer).toBeGreaterThan(front.layer);
    await undoReady(page);
    await editorBoard.canvas.press('Control+z');
    await expect.poll(layer).toBe(moved.layer);
    expect((await snapshot(page, boardId)).objects).toEqual(initial.objects);

    await editorBoard.canvas.press('Control+Shift+ArrowUp');
    await expect.poll(layer).toBeGreaterThan(front.layer);
    await editorBoard.canvas.press('Control+Shift+ArrowDown');
    await expect.poll(layer).toBeLessThan(rear.layer);
    await expectBoardFocused(page);

    const altGraphWasIgnored = await editorBoard.canvas.evaluate(node => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, key: ']' });
      Object.defineProperty(event, 'getModifierState', { value: key => key === 'AltGraph' });
      return node.dispatchEvent(event);
    });
    expect(altGraphWasIgnored).toBe(true);
    expect(await layer()).toBeLessThan(rear.layer);

    const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await editorBoard.canvas.press('Control+f');
    await expect(search).toBeFocused();
    const writes = editorBoard.writes.length;
    await search.press('Control+]');
    await search.press('Control+[');
    await expect(search).toBeFocused();
    expect(editorBoard.writes).toHaveLength(writes);
  } finally { await context.close(); }
});

test('changes an existing shape from the selection bar by keyboard or pointer without creating a new object', async ({ page }) => {
  await registerByApi(page, 'Anne Géométrie');
  const object = { ...rectangle('Point de décision', -80), fill: '#f9e1a9', linkUrl: 'https://links.example.test/decision' };
  const id = await makeBoard(page, 'Contours de la sélection', [object]);
  const { canvas, view } = await openBoard(page, id);
  const before = await snapshot(page, id);
  const center = { x: object.x + object.w / 2, y: object.y + object.h / 2 };
  const chooser = page.getByRole('group', { name: 'Changer la forme', exact: true });

  await canvas.click({ position: await positionAt(canvas, view(), center) });
  const change = page.getByRole('button', { name: 'Changer de type', exact: true });
  await change.press('Enter');
  const current = chooser.getByRole('button', { name: 'Rectangle', exact: true });
  await expect(current).toHaveAttribute('aria-pressed', 'true');
  await expect(current).toBeFocused();
  await chooser.getByRole('button', { name: 'Ellipse', exact: true }).press('Enter');
  await expect.poll(() => snapshot(page, id)).toEqual({ revision: before.revision + 1, objects: [{ ...before.objects[0], shape: 'ellipse' }] });
  await expect(chooser).toHaveCount(0);
  await expect(change).toBeFocused();
  await change.click();
  await expect(chooser.getByRole('button', { name: 'Ellipse', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  expect((await snapshot(page, id)).revision).toBe(before.revision + 1);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => snapshot(page, id)).toEqual({ revision: before.revision + 2, objects: before.objects });
});

test('Alt+M lets a reader pan over an object and return to selection without changing the scene', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Navigation'), registerByApi(reader, 'Raoul Lecture')]);
    const object = rectangle('Repère à saisir', -80);
    const id = await makeBoard(page, 'Basculer les outils de navigation', [object]);
    await grantByApi(page, id, email, 'viewer');
    const initial = await snapshot(page, id);
    const { canvas, view, writes } = await openBoard(reader, id);
    const center = { x: object.x + object.w / 2, y: object.y + object.h / 2 };
    const local = await positionAt(canvas, view(), center);
    const box = await canvas.boundingBox();
    await canvas.press('Alt+KeyM');
    await expect(canvas).toHaveCSS('cursor', 'grab');
    await reader.mouse.move(box.x + local.x, box.y + local.y);
    await reader.mouse.down();
    await reader.mouse.move(box.x + local.x + 95, box.y + local.y + 32, { steps: 4 });
    await reader.mouse.up();
    await expect.poll(() => view().x).toBeLessThan(-80);
    await canvas.press('Alt+KeyM');
    await expect(canvas).not.toHaveCSS('cursor', 'grab');
    await expect(canvas).toBeFocused();
    expect(await snapshot(page, id)).toEqual(initial);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('a short right-click adds and edits a note at the pointer, then duplicates and undoes it', async ({ page }) => {
  await registerByApi(page, 'Anne Menu');
  const boardId = await makeBoard(page, 'Note par menu contextuel');
  const { canvas, view } = await openBoard(page, boardId);

  const point = { x: -250, y: -105 };
  await rightAt(canvas, view(), point);
  const boardMenu = boardActions(page);
  await expect(boardMenu).toBeVisible();
  await expect(action(boardMenu, 'Tout afficher')).toBeVisible();
  await expect(boardMenu.getByRole('menuitemcheckbox', { name: 'Afficher la grille', exact: true })).toBeVisible();
  await (await contextCommand(boardMenu, 'Ajouter un post-it')).click();
  await expect(boardMenu).toHaveCount(0);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill('Note ouverte depuis le menu');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await snapshot(page, boardId)).objects)
    .toMatchObject([{ type: 'sticky', text: 'Note ouverte depuis le menu' }]);
  const original = (await snapshot(page, boardId)).objects[0];
  expect(Math.abs(original.x + original.w / 2 - point.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(original.y + original.h / 2 - point.y)).toBeLessThanOrEqual(1);
  expect(view()).toMatchObject({ x: 0, y: 0, zoom: 1 });

  await rightAt(canvas, view(), { x: original.x + original.w * .65, y: original.y + original.h * .65 });
  const selectionMenu = objectActions(page);
  await expect(await contextCommand(selectionMenu, 'Propriétés')).toBeVisible();
  await expect(action(selectionMenu, 'Copier le lien')).toBeVisible();
  await expect(action(selectionMenu, 'Supprimer')).toBeVisible();
  await action(selectionMenu, 'Dupliquer').click();
  await expect(selectionMenu).toHaveCount(0);
  await expect.poll(async () => (await snapshot(page, boardId)).objects.map(object => object.text))
    .toEqual([original.text, original.text]);
  const copies = (await snapshot(page, boardId)).objects;
  expect(new Set(copies.map(object => object.id)).size).toBe(2);

  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toEqual([original]);
});

test('the context menu downloads only the selected post-its, including their appearance', async ({ browserName, page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true });
  try {
    const viewer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Export'), registerByApi(viewer, 'Lou Lecture')]);
    const groupId = randomUUID();
    const first = { id: randomUUID(), groupId, type: 'sticky', text: '=Sujet "libre"', x: -250, y: -130,
      w: 180, h: 140, fill: '#35cf87', tags: ['Priorité'], linkUrl: 'https://example.test/guide' };
    const second = { id: randomUUID(), groupId, type: 'sticky', x: -40, y: -130, w: 128, h: 98 };
    const locked = { id: randomUUID(), type: 'sticky', text: 'Autre note', locked: true, x: -170, y: 120, w: 180, h: 110 };
    const shape = rectangle('Forme hors export', 130);
    const boardId = await makeBoard(page, 'Post-it au menu', [first, second, locked, shape]);
    await grantByApi(page, boardId, email, 'viewer');
    const ownerBoard = await openBoard(page, boardId);
    const { canvas, view } = await openBoard(viewer, boardId);
    const before = await snapshot(page, boardId);
    const selectNote = async (target, position, note) => rightAt(target, position, { x: note.x + 30, y: note.y + 35 });
    await selectNote(ownerBoard.canvas, ownerBoard.view(), locked);
    await expect(await contextCommand(objectActions(page), 'Post-it en CSV')).toBeVisible();
    for (const name of ['Croquis du post-it', 'Passer au croquis']) await expect(action(objectActions(page), name)).toHaveCount(0);

    await selectNote(canvas, view(), first);
    const menu = objectActions(viewer);
    for (const name of ['Croquis du post-it', 'Passer au croquis']) await expect(action(menu, name)).toHaveCount(0);
    const csvAction = await contextCommand(menu, 'Post-it en CSV');
    const [download] = await Promise.all([
      viewer.waitForEvent('download'), csvAction.click(),
    ]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename('Post-it au menu-post-it.csv', browserName));
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv.startsWith('\uFEFF"Identifiant","Texte","Couleur","Largeur","Hauteur","Lien","Étiquettes","Dernier éditeur"\r\n')).toBe(true);
    expect(csv).toContain(`"${first.id}","'=Sujet ""libre""","#35cf87","180","140","https://example.test/guide","Priorité"`);
    expect(csv).toContain(`"${second.id}","","#fff1a5","128","98","",""`);
    expect(csv).not.toContain('Autre note');
    expect(csv).not.toContain('Forme hors export');
    expect(await snapshot(page, boardId)).toEqual(before);
    await selectNote(canvas, view(), shape);
    await expect(await contextCommand(menu, 'Image PNG')).toBeVisible();
    await expect(await contextCommand(menu, 'Post-it en CSV')).toHaveCount(0);
  } finally { await context.close(); }
});

test('adding a heading from the background menu opens native text at the pointer', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Titres du tableau'), registerByApi(reader, 'Lecture des titres')]);
    const boardId = await makeBoard(page, 'Titre par menu contextuel');
    await grantByApi(page, boardId, email, 'viewer');
    const { canvas, view } = await openBoard(page, boardId);
    const point = { x: -225, y: -82 };
    await rightAt(canvas, view(), point);
    await (await contextCommand(boardActions(page), 'Ajouter un titre')).click();
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeFocused();
    await editor.fill('Préparer la revue');
    await editor.press('Control+Enter');
    await expect.poll(async () => (await snapshot(page, boardId)).objects)
      .toMatchObject([{ type: 'text', text: 'Préparer la revue', fontSize: 57, fontWeight: 'bold' }]);
    // La hauteur suit le texte dans une seconde écriture.
    await expect(page.locator('#connection-status')).toHaveText('En direct');
    const [title] = (await snapshot(page, boardId)).objects;
    expect(Math.abs(title.x - point.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(title.y - point.y)).toBeLessThanOrEqual(1);

    const boundsReceived = [];
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'board-canvas-bounds') boundsReceived.push(message.canvasBounds.bounds);
    }));
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await snapshot(page, boardId)).objects).toEqual([title]);
    const readBoard = await openBoard(reader, boardId);
    await readBoard.canvas.press('Shift+F10');
    await expect(action(boardActions(reader), 'Tout afficher')).toBeVisible();
    await expect(await contextCommand(boardActions(reader), 'Ajouter un titre')).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await readBoard.canvas.press('Control+Alt+KeyH');
    await readBoard.canvas.press('Control+Alt+KeyT');
    await expect(reader.getByTestId('canvas-text-editor')).toHaveCount(0);
    expect(readBoard.writes).toEqual([]);

    await rightAt(canvas, view(), { x: 365, y: 0 });
    const menu = boardActions(page);
    await expect(await contextCommand(menu, 'Ajouter un titre')).toBeVisible();
    await expect.poll(() => boundsReceived).toEqual([]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const { draftScope, revision } = await (await page.request.get(`/api/boards/${boardId}`)).json();
    const bounded = await page.request.patch(`/api/boards/${boardId}/appearance/canvas-bounds`, {
      headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 420, height: 360 }, draftScope },
    });
    expect(bounded.status()).toBe(200);
    await expect.poll(() => boundsReceived).toEqual([{ width: 420, height: 360 }]);
    await (await contextCommand(menu, 'Ajouter un titre')).click();
    await expect(page.getByText('Choisissez un point dans la zone visible pour ajouter le titre.', { exact: true })).toBeVisible();
    expect(await snapshot(page, boardId)).toEqual({ revision, objects: [title] });
  } finally { await readerContext.close(); }
});

test('the title shortcut opens native text at the center without interrupting an active compose field', async ({ page }) => {
  await registerByApi(page, 'Titres clavier');
  const boardId = await makeBoard(page, 'Titre près du centre');
  const { canvas } = await openBoard(page, boardId);
  await canvas.press('Control+Alt+KeyH');
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  // Le texte d’attente est choisi : taper le remplace.
  await expect(editor).toHaveValue('Titre');
  expect(await editor.evaluate(({ selectionStart, selectionEnd }) => [selectionStart, selectionEnd])).toEqual([0, 5]);
  await editor.pressSequentially('Ordre du jour');
  await editor.press('Control+Alt+KeyH');
  await expect(editor).toHaveValue('Ordre du jour');
  await editor.press('Control+Enter');
  await expect(boardActions(page)).toHaveCount(0);
  await expect(objectActions(page)).toHaveCount(0);
  await expect.poll(async () => (await snapshot(page, boardId)).objects)
    .toMatchObject([{ type: 'text', x: -250, y: -40.5, w: 500, h: 81, text: 'Ordre du jour', fontSize: 57, fontWeight: 'bold' }]);
  await expect(editor).toHaveCount(0);

  await canvas.press('Control+Alt+KeyT');
  await expect(editor).toBeFocused();
  await editor.fill('Préparer les notes');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await snapshot(page, boardId)).objects.map(object => object.text))
    .toEqual(['Ordre du jour', 'Préparer les notes']);
  const paragraph = (await snapshot(page, boardId)).objects.find(object => object.text === 'Préparer les notes');
  // Le titre tient déjà le centre : le texte se pose juste à côté.
  expect(paragraph).toMatchObject({ type: 'text', x: -250, w: 500, h: 67, fontSize: 46 });
  expect(Math.abs(paragraph.y + 33.5)).toBeGreaterThanOrEqual(74);
  expect(Math.abs(paragraph.y + 33.5)).toBeLessThan(110);
  expect(paragraph.fontWeight).toBeUndefined();
});

test('maintenir C enchaîne les liaisons et rend la main après le dernier glisser', async ({ page }) => {
  await registerByApi(page, 'Claude Liaisons');
  const first = rectangle('Départ', -320);
  const mid = { ...rectangle('Étape', -80), y: 70 };
  const last = rectangle('Arrivée', 150);
  const boardId = await makeBoard(page, 'Liaisons successives', [first, mid, last]);
  const { canvas, view } = await openBoard(page, boardId);
  const button = name => page.getByRole('button', { name, exact: true });
  const connector = button('Formes et connecteurs');
  const hand = button('Déplacer la vue (H)');
  const moveTo = async object => {
    const box = await canvas.boundingBox();
    const point = await positionAt(canvas, view(), { x: object.x + object.w / 2, y: object.y + object.h / 2 });
    await page.mouse.move(box.x + point.x, box.y + point.y, { steps: 4 });
  };
  const links = async () => (await snapshot(page, boardId)).objects.filter(object => object.type === 'connector')
    .map(object => [object.fromId, object.toId]);

  await canvas.press('?');
  await expect(await announcedKeys(page, 'Relier plusieurs objets à la suite')).toHaveText('Maintenir C et glisser');
  await canvas.press('?');
  await expect(shortcutsPanel(page)).toHaveCount(0);
  await canvas.press('h');
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await moveTo(first);
  await page.mouse.down();
  await page.keyboard.down('c');
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.up();
  await page.keyboard.up('c');
  await page.keyboard.down('c');
  await expect(connector).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveCSS('cursor', 'crosshair');
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.down();
  await moveTo(mid);
  await page.mouse.up();
  await expect.poll(links).toEqual([[first.id, mid.id]]);
  await expect(connector).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.down('c');
  await moveTo(mid);
  await page.mouse.down();
  await moveTo(last);
  await page.mouse.up();
  await expect.poll(links).toEqual([[first.id, mid.id], [mid.id, last.id]]);
  await page.keyboard.up('c');
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveCSS('cursor', 'grab');

  await moveTo(first);
  await page.keyboard.down('c');
  await page.mouse.down();
  await page.keyboard.up('c');
  await moveTo(last);
  await page.mouse.up();
  await expect.poll(links).toEqual([[first.id, mid.id], [mid.id, last.id], [first.id, last.id]]);
  await expect(hand).toHaveAttribute('aria-pressed', 'true');
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(links).toEqual([[first.id, mid.id], [mid.id, last.id]]);
  await canvas.press('l');
  await expect(connector).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.down('c');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('c');
  await expect(connector).toHaveAttribute('aria-pressed', 'true');
  // Sans tracé ni sélection, C change d’outil comme les autres touches.
  await canvas.press('c');
  await expect(button('Commentaire (C)')).toHaveAttribute('aria-pressed', 'true');
  await expect(connector).not.toHaveAttribute('aria-pressed', 'true');
  await expect.poll(links).toEqual([[first.id, mid.id], [mid.id, last.id]]);
});

test('C respecte la saisie, Échap, la perte du focus et le retrait du droit', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [email] = await Promise.all([registerByApi(editor, 'Claude Édition'), registerByApi(page, 'Lou Tableau')]);
    const boardId = await makeBoard(page, 'Interruption du connecteur', [rectangle('Source', -240), rectangle('Cible', 80)]);
    await grantByApi(page, boardId, email, 'editor');
    const { canvas, view, writes } = await openBoard(editor, boardId);
    const connector = editor.getByRole('button', { name: 'Formes et connecteurs', exact: true });
    const armedConnector = editor.getByRole('button', { name: 'Formes et connecteurs', exact: true, pressed: true });
    const text = editor.getByTestId('canvas-text-editor');
    await canvas.dblclick({ position: await positionAt(canvas, view(), { x: -160, y: 0 }) });
    await expect(text).toBeFocused();
    await text.fill('');
    await text.press('c');
    await expect(text).toHaveValue('c');
    await text.press('Escape');
    await expect(text).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page, boardId)).objects.map(object => object.text)).toEqual(['c', 'Cible']);
    const original = await snapshot(page, boardId);
    const saved = writes.length;
    await canvas.focus();
    await canvas.dispatchEvent('keydown', { key: 'c', code: 'KeyC', isComposing: true });
    await expect(connector).toBeVisible();
    await expect(armedConnector).toHaveCount(0);
    const box = await canvas.boundingBox();
    const start = await positionAt(canvas, view(), { x: -160, y: 0 });
    const end = await positionAt(canvas, view(), { x: 160, y: 0 });
    const hand = editor.getByRole('button', { name: 'Déplacer la vue (H)', exact: true });
    await armTool(editor, 'h');
    for (const cancel of ['Escape', 'focus', 'blur', 'viewer']) {
      await canvas.focus();
      await editor.keyboard.down('c');
      await expect(connector).toHaveAttribute('aria-pressed', 'true');
      await editor.mouse.move(box.x + start.x, box.y + start.y);
      await editor.mouse.down();
      await editor.mouse.move(box.x + end.x, box.y + end.y, { steps: 4 });
      if (cancel === 'Escape') await editor.keyboard.press('Escape');
      if (cancel === 'focus') await connector.focus();
      if (cancel === 'blur') await editor.evaluate(() => window.dispatchEvent(new Event('blur')));
      if (cancel === 'viewer') {
        await grantByApi(page, boardId, email, 'viewer');
        await expect(connector).toHaveCount(0);
      }
      await expect(armedConnector).toHaveCount(0);
      await expect(hand).toHaveAttribute('aria-pressed', 'true');
      await editor.mouse.up();
      await canvas.focus();
      await editor.keyboard.down('c');
      await expect(armedConnector).toHaveCount(0);
      await expect(hand).toHaveAttribute('aria-pressed', 'true');
      await editor.keyboard.up('c');
    }
    await editor.keyboard.down('c');
    await expect(armedConnector).toHaveCount(0);
    await expect(hand).toHaveAttribute('aria-pressed', 'true');
    await editor.keyboard.up('c');
    await canvas.press('?');
    await expect(await announcedKeys(editor, 'Voir tout le contenu')).toBeVisible();
    await expect(await announcedKeys(editor, 'Relier plusieurs objets à la suite')).toHaveCount(0);
    expect(writes).toHaveLength(saved);
    expect(await snapshot(page, boardId)).toEqual(original);
  } finally { await context.close(); }
});

test('un double-clic avec le connecteur temporaire laisse la forme intacte', async ({ page }) => {
  await registerByApi(page, 'Claude Double clic');
  const boardId = await makeBoard(page, 'Double clic et connecteur', [rectangle('Intacte', -80)]);
  const { canvas, writes } = await openBoard(page, boardId);
  await canvas.focus();
  await canvas.hover();
  const editor = page.getByTestId('canvas-text-editor');
  for (const temporaryClick of [2, 1]) {
    for (const clickCount of [1, 2]) {
      if (clickCount === temporaryClick) await page.keyboard.down('c');
      await page.mouse.down({ clickCount });
      if (clickCount === temporaryClick) await page.keyboard.up('c');
      await page.mouse.up({ clickCount });
    }
    await expect(editor).toHaveCount(0);
  }
  expect(writes).toEqual([]);
  await canvas.dblclick();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('Intacte');
});

test('line connector and image shortcuts reuse the native canvas tools', async ({ page }) => {
  await registerByApi(page, 'Création clavier');
  const first = { ...rectangle('Point de départ du connecteur', -320), stroke: '#627899' };
  const last = rectangle('Arrivée du connecteur', 170);
  const boardId = await makeBoard(page, 'Liaisons et import au clavier', [first, last]);
  const { canvas, view } = await openBoard(page, boardId);
  const button = name => page.getByRole('button', { name, exact: true });
  const pointFor = object => positionAt(canvas, view(), { x: object.x + object.w / 2, y: object.y + object.h / 2 });
  await canvas.press('Control+Alt+KeyL');
  await expect.poll(async () => (await snapshot(page, boardId)).objects.find(object => object.type === 'line'))
    .toMatchObject({ x: -81, y: 0, w: 162, h: 0, color: expect.stringMatching(/^#[0-9a-f]{6}$/u) });

  await canvas.press('Escape');
  await canvas.press('Control+Alt+KeyC');
  // Sans sélection, la liaison naît au centre de la vue, choisie, à côté de la ligne déjà là.
  await expect.poll(async () => (await snapshot(page, boardId)).objects.filter(object => object.type === 'connector'))
    .toEqual([expect.objectContaining({ x: -81, y: -41.5, w: 162, h: 0, lineEndArrow: 'arrow' })]);
  await expect(button('Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await canvas.press('Delete');
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(3);
  await canvas.press('l');
  await expect(button('Formes et connecteurs')).toHaveAttribute('aria-pressed', 'true');
  const bounds = await canvas.boundingBox();
  const from = await pointFor(first);
  const to = await pointFor(last);
  await page.mouse.move(bounds.x + from.x, bounds.y + from.y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + to.x, bounds.y + to.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await snapshot(page, boardId)).objects.find(object => object.type === 'connector'))
    .toMatchObject({ fromId: first.id, toId: last.id });
  await expect(button('Sélection (V)')).toHaveAttribute('aria-pressed', 'true');

  await canvas.click({ position: await positionAt(canvas, view(), { x: first.x + first.w / 2, y: first.y + first.h / 4 }) });
  await expect((await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(first.text);
  await canvas.press('Control+Alt+KeyC');
  await expect(page.getByText('Style copié.', { exact: true })).toBeVisible();
  await expect(button('Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Formes et connecteurs', exact: true, pressed: true })).toHaveCount(0);
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(4);

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), canvas.press('Control+Alt+KeyU')]);
  const bytes = await page.evaluate(async () => {
    const source = document.createElement('canvas');
    source.width = 42;
    source.height = 26;
    const context = source.getContext('2d');
    context.fillStyle = '#226e91';
    context.fillRect(0, 0, source.width, source.height);
    const blob = await new Promise(resolve => source.toBlob(resolve, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await chooser.setFiles({ name: 'image-recette.png', mimeType: 'image/png', buffer: Buffer.from(bytes) });
  await expect.poll(async () => (await snapshot(page, boardId)).objects.find(object => object.type === 'image'))
    .toMatchObject({ x: -21, y: -13, w: 42, h: 26, url: expect.stringMatching(/^data:image\//u) });
});

test('a reader fits the selection from its menu and Alt+2 without changing the board', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Cadrage du tableau'), registerByApi(reader, 'Lecture du cadrage')]);
    const first = rectangle('Premier objet', -210);
    const second = rectangle('Deuxième objet', 70);
    const farAway = rectangle('Objet éloigné', 8000);
    const boardId = await makeBoard(page, 'Cadrage de la sélection', [first, second, farAway]);
    await grantByApi(page, boardId, email, 'viewer');
    const before = await snapshot(page, boardId);
    const { canvas, view, writes } = await openBoard(reader, boardId);
    const firstCenter = { x: first.x + first.w / 2, y: -10 };
    const secondCenter = { x: second.x + second.w / 2, y: -10 };
    await canvas.click({ position: await positionAt(canvas, view(), firstCenter) });
    await canvas.click({ position: await positionAt(canvas, view(), secondCenter), modifiers: ['Shift'] });
    await rightAt(canvas, view(), firstCenter);
    await (await contextCommand(objectActions(reader), 'Zoomer sur la sélection')).click();
    const center = { x: (firstCenter.x + secondCenter.x) / 2, y: 0 };
    const offset = async () => Math.abs(view().x - (await freeCenter(canvas, center, view().zoom)).x);
    await expect.poll(offset).toBeLessThan(3);
    await expect.poll(() => view().zoom).toBeGreaterThan(1.2);

    await canvas.press('Alt+Digit1');
    await expect.poll(() => view().zoom).toBeLessThan(0.5);
    await canvas.press('Alt+Digit2');
    await expect.poll(offset).toBeLessThan(3);
    await expect.poll(() => view().zoom).toBeGreaterThan(1.2);
    await canvas.press('Control+Alt+Digit0');
    await expect.poll(() => view().zoom).toBeCloseTo(1, 3);
    await canvas.press('0');
    await expect.poll(() => view().zoom).toBeLessThan(0.5);
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('a reader exports only the selected scene in PNG and SVG from the context menu', async ({ browserName, page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, acceptDownloads: true });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Célia Export'), registerByApi(reader, 'Ari Lecture')]);
    const frame = { id: randomUUID(), type: 'frame', text: 'ÉlanBleu', x: 10, y: -60, w: 190, h: 110 };
    const scene = [
      { id: randomUUID(), type: 'sticky', text: 'AtlasVert', x: -250, y: -70, w: 175, h: 140 },
      frame,
      { id: randomUUID(), type: 'rect', text: 'DansLeCadre', x: 20, y: -28, w: 170, h: 66, frameParentId: frame.id },
      { id: randomUUID(), type: 'sticky', text: 'TémoinTransparent', x: 49, y: -17, w: 55, h: 40, opacity: 0, frameParentId: frame.id },
      { id: randomUUID(), type: 'sticky', text: 'TémoinHorsLimites', x: 950, y: -8, w: 100, h: 88, frameParentId: frame.id },
      { id: randomUUID(), type: 'sticky', text: 'TémoinEnDehors', x: 280, y: 170, w: 180, h: 130 },
    ];
    const id = await makeBoard(page, 'Essai de sélection', scene);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
    const bounds = await page.request.patch(`/api/boards/${id}/appearance/canvas-bounds`, {
      headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 1600, height: 900 }, draftScope },
    });
    expect(bounds.status()).toBe(200);
    await grantByApi(page, id, email, 'viewer');
    const { canvas, view, writes } = await openBoard(reader, id);
    await expect(reader.getByRole('button', { name: 'Fermer le volet', exact: true })).toHaveCount(0);
    const before = await snapshot(reader, id);
    const first = { x: -190, y: -15 };
    await canvas.click({ position: await positionAt(canvas, view(), first) });
    await canvas.click({ position: await positionAt(canvas, view(), { x: frame.x, y: -35 }), modifiers: ['Shift'] });

    async function download(format) {
      await rightAt(canvas, view(), first);
      await expect(await contextCommand(objectActions(reader), 'Image PNG')).toBeFocused();
      const image = await contextCommand(objectActions(reader), `Image ${format}`);
      const [file] = await Promise.all([reader.waitForEvent('download'), image.press('Enter')]);
      expect(file.suggestedFilename()).toBe(expectedDownloadFilename(`Essai de sélection-selection.${format.toLowerCase()}`, browserName));
      return readFile(await file.path());
    }

    const svg = (await download('SVG')).toString('utf8');
    expect(svg).toContain('AtlasVert');
    expect(svg).toContain('ÉlanBleu');
    expect(svg).toContain('DansLeCadre');
    expect(svg).not.toContain('TémoinTransparent');
    expect(svg).not.toContain('TémoinHorsLimites');
    expect(svg).not.toContain('TémoinEnDehors');
    const png = await download('PNG');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBeGreaterThan(900);
    expect(png.readUInt32BE(16)).toBeLessThan(1100);
    expect(await snapshot(reader, id)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('Control and Command plus Alt restore canvas zoom without accepting AltGr', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Édition taille réelle'), registerByApi(reader, 'Lecture taille réelle')]);
    const boardId = await makeBoard(page, 'Canevas à taille réelle', [rectangle('Repère', 36)]);
    await grantByApi(page, boardId, email, 'viewer');
    const before = await snapshot(page, boardId);
    for (const actor of [page, reader]) {
      const { canvas, view, writes } = await openBoard(actor, boardId);
      const zoomIn = actor.getByRole('button', { name: 'Augmenter le zoom', exact: true });
      for (const modifier of ['Control', 'Meta']) {
        await zoomIn.click();
        await expect.poll(() => view().zoom).toBeGreaterThan(1.1);
        await canvas.focus();
        await canvas.press(`${modifier}+Alt+Digit0`);
        await expect.poll(() => view().zoom).toBeCloseTo(1, 3);
      }
      await zoomIn.click();
      await expect.poll(() => view().zoom).toBeGreaterThan(1.1);
      const notHandled = await canvas.evaluate(node => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, altKey: true,
          key: '0', code: 'Digit0' });
        Object.defineProperty(event, 'getModifierState', { value: key => key === 'AltGraph' });
        return node.dispatchEvent(event);
      });
      expect(notHandled).toBe(true);
      await zoomIn.focus();
      await expect(zoomIn).toBeFocused();
      await zoomIn.press('Meta+Alt+Digit0');
      expect(view().zoom).toBeGreaterThan(1.1);
      expect(writes).toEqual([]);
    }
    await openShortcuts(reader);
    await expect(await announcedKeys(reader, 'Revenir à 100 %')).toHaveText(/^(?:Ctrl|⌘) \+ (?:Alt|Option) \+ 0, du pavé numérique en AZERTY$/u);
    expect(await snapshot(page, boardId)).toEqual(before);
  } finally { await context.close(); }
});

test('a reader zooms an arbitrary area in and out without changing the board', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Cadrage libre'), registerByApi(reader, 'Lecture du zoom')]);
    const object = rectangle('Repère du cadrage', -130);
    const boardId = await makeBoard(page, 'Zoom par zone', [object]);
    await grantByApi(page, boardId, email, 'viewer');
    const before = await snapshot(page, boardId);
    const { canvas, view, writes } = await openBoard(reader, boardId);
    const box = await canvas.boundingBox();
    await canvas.focus();
    await reader.keyboard.down('z');
    await expect(canvas).toHaveCSS('cursor', 'zoom-in');
    await reader.mouse.move(box.x + box.width / 2 - 240, box.y + box.height / 2 - 160);
    await reader.mouse.down();
    await reader.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 100);
    expect(view()).toMatchObject({ x: 0, y: 0, zoom: 1 });
    await reader.mouse.up();
    await reader.keyboard.up('z');
    await expect.poll(() => Math.abs(view().x - (-60))).toBeLessThanOrEqual(1);
    await expect.poll(() => Math.abs(view().y - (-30))).toBeLessThanOrEqual(1);
    await expect.poll(() => view().zoom).toBeGreaterThan(1.9);

    await reader.keyboard.down('Alt');
    await reader.keyboard.down('z');
    await expect(canvas).toHaveCSS('cursor', 'zoom-out');
    await reader.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + 130);
    await reader.mouse.down();
    await reader.mouse.move(box.x + box.width / 2 - 260, box.y + box.height / 2 - 130);
    await reader.mouse.up();
    await reader.keyboard.up('z');
    await reader.keyboard.up('Alt');
    await expect.poll(() => view().zoom).toBeCloseTo(1, 2);
    expect(view().x).toBeLessThan(-65);
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('zoom clicks keep the pointer anchored and canceled drags leave the selection intact', async ({ page }) => {
  await registerByApi(page, 'Zoom au pointeur');
  const object = rectangle('Repère sélectionné', 135);
  const boardId = await makeBoard(page, 'Gestes de zoom annulables', [object]);
  const before = await snapshot(page, boardId);
  const { canvas, view, writes } = await openBoard(page, boardId);
  const point = { x: 190, y: -30 };
  const position = await positionAt(canvas, view(), point);
  const box = await canvas.boundingBox();
  const x = box.x + position.x;
  const y = box.y + position.y;
  await canvas.click({ position });
  for (const cancel of ['escape', 'blur', 'window-blur']) {
    await canvas.focus();
    await page.keyboard.down('z');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 160, y + 100);
    if (cancel === 'escape') await page.keyboard.press('Escape');
    else if (cancel === 'blur') await canvas.evaluate(element => element.blur());
    else await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.mouse.up();
    await page.keyboard.up('z');
    await expect(canvas).not.toHaveCSS('cursor', 'zoom-in');
    expect(view()).toMatchObject({ x: 0, y: 0, zoom: 1 });
  }
  await canvas.focus();
  await page.keyboard.down('z');
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'right' });
  await page.keyboard.press('Escape');
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('z');
  await expect(objectActions(page)).toHaveCount(0);
  await expect(boardActions(page)).toHaveCount(0);
  await canvas.press('Alt+Digit2');
  await expect.poll(async () => view().x - (await freeCenter(canvas, { x: object.x + object.w / 2, y: 0 }, view().zoom)).x).toBeCloseTo(0, 0);
  await canvas.press('Control+Alt+Digit0');
  await expect.poll(() => view().zoom).toBeCloseTo(1, 3);

  const anchor = await positionAt(canvas, view(), point);
  await page.keyboard.down('z');
  await page.mouse.dblclick(box.x + anchor.x, box.y + anchor.y);
  await page.keyboard.up('z');
  await expect.poll(() => view().zoom).toBeCloseTo(1.44, 2);
  const after = await positionAt(canvas, view(), point);
  expect(Math.abs(after.x - anchor.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - anchor.y)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);

  await page.keyboard.down('Alt');
  await page.keyboard.down('z');
  await page.mouse.click(box.x + anchor.x, box.y + anchor.y);
  await page.keyboard.up('z');
  await page.keyboard.up('Alt');
  await expect.poll(() => view().zoom).toBeCloseTo(1.2, 2);
  expect(await snapshot(page, boardId)).toEqual(before);
  expect(writes).toEqual([]);
});

test('holding X magnifies only the hovered object without moving the reader camera', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 900, height: 660 } });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Aperçu d’objet'), registerByApi(reader, 'Lecture d’aperçu')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Décider ensemble', color: '#f7d96c', x: -220, y: -70, w: 105, h: 84 };
    const shape = { ...rectangle('Forme à inspecter', 108), fill: '#99bffa' };
    const boardId = await makeBoard(page, 'Aperçu au survol', [note, shape]);
    await grantByApi(page, boardId, email, 'viewer');
    const ellipse = { ...shape, id: randomUUID(), type: 'ellipse', shape: 'ellipse', text: 'Ellipse liée', fill: '#9ce5c8' };
    const sourceId = await makeBoard(page, 'Origine de l’ellipse', [ellipse]);
    await grantByApi(page, sourceId, email, 'viewer');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const { draftScope } = await (await page.request.get(`/api/boards/${boardId}`)).json();
    const projectionPath = `/api/boards/${boardId}/synced-copies`;
    const copy = await page.request.post(projectionPath, { headers: { 'X-Canevif-Account': user.id }, data: {
      id: randomUUID(), draftScope, sourceBoardId: sourceId, sourceObjectId: ellipse.id, x: ellipse.x, y: ellipse.y,
    } });
    expect(copy.status()).toBe(201);
    const before = await snapshot(page, boardId);
    const [opened] = await Promise.all([
      openBoard(reader, boardId),
      reader.waitForResponse(response => response.status() === 200 && new URL(response.url()).pathname === projectionPath),
    ]);
    const { canvas, view, writes } = opened;
    const preview = reader.getByTestId('canvas-object-preview');
    const surface = await canvas.boundingBox();
    const notePoint = await positionAt(canvas, view(), { x: note.x + note.w / 2, y: note.y + note.h / 2 });
    const corner = await positionAt(canvas, view(), { x: shape.x + 10, y: shape.y + 10 });
    const ellipseCenter = await positionAt(canvas, view(), { x: ellipse.x + ellipse.w / 2, y: ellipse.y + ellipse.h / 2 });
    const hover = ({ x, y }) => reader.mouse.move(surface.x + x, surface.y + y);
    const painted = (red, green, blue) => preview.evaluate((element, [r, g, b]) => {
      const data = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
      let matching = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (data[index] === r && data[index + 1] === g && data[index + 2] === b && data[index + 3] === 255) matching++;
      }
      return matching;
    }, [red, green, blue]);

    await canvas.focus();
    await hover(notePoint);
    await expect(preview).toBeHidden();
    await reader.keyboard.down('x');
    await expect(preview).toBeVisible();
    await expect.poll(() => painted(247, 217, 108)).toBeGreaterThan(500);
    expect((await preview.boundingBox()).width).toBeGreaterThan(note.w * 1.4);
    if (test.info().project.name === 'chromium') await reader.screenshot({ path: '.local/survol-chromium.png' });

    await hover(corner);
    await expect.poll(() => painted(153, 191, 250)).toBeGreaterThan(500);
    await hover(ellipseCenter);
    await expect.poll(() => painted(156, 229, 200)).toBeGreaterThan(500);
    const shapePreview = await preview.boundingBox();
    expect(shapePreview.x).toBeGreaterThanOrEqual(surface.x);
    expect(shapePreview.x + shapePreview.width).toBeLessThanOrEqual(surface.x + surface.width);
    await hover({ x: surface.width / 2, y: surface.height / 2 });
    await expect(preview).toBeHidden();
    await hover(notePoint);
    await expect(preview).toBeVisible();
    await reader.keyboard.up('x');
    await expect(preview).toBeHidden();

    await reader.keyboard.down('x');
    await expect(preview).toBeVisible();
    await reader.keyboard.press('Escape');
    await expect(preview).toBeHidden();
    await reader.keyboard.up('x');
    expect(view()).toMatchObject({ x: 0, y: 0, zoom: 1 });
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('duplicating a free frame alone keeps its appearance and leaves its child in the source', async ({ page }) => {
  await registerByApi(page, 'Zones de recette');
  const frame = { id: randomUUID(), type: 'frame', x: -145, y: -120, w: 360, h: 230, text: 'Zone libre',
    stroke: '#345abc', fill: '#deedff', strokeWidth: 3, linePattern: 'dashed' };
  const child = { ...rectangle('Contenu de la zone', -30), frameParentId: frame.id };
  const boardId = await makeBoard(page, 'Copier la zone sans le contenu', [frame, child]);
  const { canvas, view } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  await rightAt(canvas, view(), { x: frame.x + 1, y: frame.y + 105 });
  await (await contextCommand(objectActions(page), 'Dupliquer la zone sans son contenu')).click({ timeout: 5000 });
  await expect.poll(async () => (await snapshot(page, boardId)).objects.length).toBe(3);
  const copied = (await snapshot(page, boardId)).objects;
  expect(copied.filter(object => object.id === frame.id || object.id === child.id)).toEqual(before.objects);
  expect(copied.find(object => object.id !== frame.id && object.id !== child.id)).toMatchObject({
    type: 'frame', text: frame.text, w: frame.w, h: frame.h, fill: frame.fill, stroke: frame.stroke,
    strokeWidth: frame.strokeWidth, linePattern: frame.linePattern,
  });
});

test('Alt+Shift drag places a free frame shell and Escape cancels the gesture', async ({ page }) => {
  await registerByApi(page, 'Zones au pointeur');
  const frame = { id: randomUUID(), type: 'frame', x: -145, y: -120, w: 360, h: 230, text: 'Zone libre',
    stroke: '#345abc', fill: '#deedff', strokeWidth: 3, linePattern: 'dashed' };
  const child = { ...rectangle('Contenu de la zone', -30), frameParentId: frame.id };
  const boardId = await makeBoard(page, 'Déposer une copie vide', [frame, child]);
  const workshopStates = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framereceived', ({ payload }) => {
      const { type, active } = JSON.parse(String(payload));
      if (type === 'private-workshop-changed') workshopStates.push(active);
    });
  });
  const { canvas, view, writes } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  const box = await canvas.boundingBox();
  const border = await positionAt(canvas, view(), { x: frame.x + 1, y: frame.y + 105 });
  const start = { x: box.x + border.x, y: box.y + border.y };
  const offset = { x: 90, y: 55 };
  const title = await positionAt(canvas, view(), { x: frame.x + 13, y: frame.y - 14 });
  const titleStart = { x: box.x + title.x, y: box.y + title.y };
  const titleOffset = { x: -55, y: -70 };

  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + offset.x, start.y + offset.y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + offset.x, start.y + offset.y, { steps: 4 });
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const workshop = data => page.request.post(`/api/boards/${boardId}/private-workshop`, {
      headers: { 'X-Canevif-Account': user.id }, data,
    });
    const started = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
    expect(started.status()).toBe(200);
    const { round } = await started.json();
    const closed = await workshop({ action: 'close', roundId: round.id });
    expect(closed.status()).toBe(200);
    await expect.poll(() => workshopStates).toEqual([true, false]);
    await page.mouse.up();
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + offset.x, start.y + offset.y, { steps: 4 });
    expect(await snapshot(page, boardId)).toEqual(before);
    await page.mouse.up();
    await expect.poll(async () => (await snapshot(page, boardId)).revision).toBe(before.revision + 1);

    await page.mouse.move(titleStart.x, titleStart.y);
    await page.mouse.down();
    await page.mouse.move(titleStart.x + titleOffset.x, titleStart.y + titleOffset.y, { steps: 4 });
    await page.mouse.up();
  } finally {
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
  }

  await expect.poll(async () => (await snapshot(page, boardId)).revision).toBe(before.revision + 2);
  const copied = (await snapshot(page, boardId)).objects;
  expect(copied.filter(object => object.id === frame.id || object.id === child.id)).toEqual(before.objects);
  expect(copied.filter(object => object.id !== frame.id && object.id !== child.id)).toEqual(
    [offset, titleOffset].map(({ x, y }) => expect.objectContaining({
      type: 'frame', x: frame.x + x, y: frame.y + y, w: frame.w, h: frame.h, text: frame.text,
      stroke: frame.stroke, fill: frame.fill, strokeWidth: frame.strokeWidth, linePattern: frame.linePattern,
    })),
  );
});

test('Alt drag places copies of the selected notes without moving either source and supports undo and redo', async ({ page }) => {
  await registerByApi(page, 'Duplication de notes');
  const note = (text, x, fill) => ({ id: randomUUID(), type: 'sticky', x, y: -110, w: 130, h: 120, text, fill,
    stickySketch: [[[30, 30], [940, 930]]] });
  const sources = [note('Décision', -245, '#ecc2ff'),
    { ...note('Action', -60, '#e5f57e'), rotation: 40, rotationActive: true }];
  const boardId = await makeBoard(page, 'Notes à déplacer en copie', sources);
  const { canvas, view, writes } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  const positions = await Promise.all(sources.map(source => positionAt(canvas, view(), { x: source.x + 55, y: source.y + 40 })));
  const box = await canvas.boundingBox();
  const delta = { x: 325, y: 165 };
  const sample = await positionAt(canvas, view(), { x: sources[0].x + 16, y: sources[0].y + 32 });
  const destination = { x: sample.x + delta.x, y: sample.y + delta.y };
  const pixel = point => canvas.evaluate((surface, at) => {
    const ratio = surface.width / surface.clientWidth;
    return Array.from(surface.getContext('2d').getImageData(Math.round(at.x * ratio), Math.round(at.y * ratio), 1, 1).data);
  }, point);
  async function select() {
    await canvas.click({ position: positions[0] });
    await canvas.click({ position: positions[1], modifiers: ['Shift'] });
  }
  async function drag(cancel) {
    await page.keyboard.down('Alt');
    try {
      const { x, y } = positions[0];
      await page.mouse.move(box.x + x, box.y + y);
      await page.mouse.down();
      const empty = await pixel(destination);
      const source = await pixel(sample);
      await page.mouse.move(box.x + x + delta.x, box.y + y + delta.y, { steps: 4 });
      await expect.poll(() => pixel(destination)).not.toEqual(empty);
      expect(await pixel(sample)).toEqual(source);
      expect(await snapshot(page, boardId)).toEqual(before);
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
    } finally { await page.keyboard.up('Alt'); }
  }

  await select();
  await drag(true);
  expect(writes).toEqual([]);
  await select();
  await drag(false);
  const read = async () => (await snapshot(page, boardId)).objects;
  await expect.poll(read).toHaveLength(4);
  expect((await read()).slice(0, 2)).toEqual(before.objects);
  const copies = sources.map(source => expect.objectContaining({ type: 'sticky', text: source.text, fill: source.fill,
    stickySketch: source.stickySketch, x: source.x + delta.x, y: source.y + delta.y, w: source.w, h: source.h,
    ...(source.rotationActive && { rotation: source.rotation, rotationActive: true }) }));
  expect((await read()).slice(2)).toEqual(copies);
  // Le serveur peut répondre avant que Playwright n’ait signalé le message envoyé.
  await expect.poll(() => writes).toEqual(['op-batch-create-rich-text']);
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(read).toEqual(before.objects);
  await expect(page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+Shift+z');
  await expect.poll(async () => (await read()).slice(2)).toEqual(copies);
});

test('Alt drag places a paragraph, a shape and a note as one copy', async ({ page }) => {
  await registerByApi(page, 'Célia Copie mixte');
  const shape = { id: randomUUID(), type: 'rect', text: 'Repère', shape: 'rounded-rectangle', fill: '#e5f57e',
    x: -280, y: -125, w: 150, h: 95 };
  const text = { id: randomUUID(), type: 'text', text: 'Étudier le parcours', fontStyle: 'italic', x: -83, y: -118, w: 145, h: 90 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Décision', fill: '#ecc2ff', stickySketch: [[[30, 30], [940, 930]]],
    x: 120, y: -112, w: 170, h: 125, rotation: 40, rotationActive: true };
  const sources = [shape, text, note];
  const id = await makeBoard(page, 'Copie mixte', sources);
  const { canvas, view, writes } = await openBoard(page, id);
  const before = await snapshot(page, id);
  const positions = await Promise.all(sources.map(object => positionAt(canvas, view(), {
    x: object.x + object.w / 2, y: object.y + object.h / 2,
  })));
  for (const [index, position] of positions.entries()) {
    await canvas.click({ position, modifiers: index ? ['Shift'] : [] });
  }
  const box = await canvas.boundingBox();
  const start = { x: box.x + positions[0].x, y: box.y + positions[0].y };
  const movement = { x: 145, y: 170 };
  await page.keyboard.down('Alt');
  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + movement.x, start.y + movement.y, { steps: 4 });
    await expect(canvas).toHaveCSS('cursor', 'copy');
    expect(await snapshot(page, id)).toEqual(before);
    await page.mouse.up();
  } finally { await page.keyboard.up('Alt'); }
  const readObjects = async () => (await snapshot(page, id)).objects;
  const expected = sources.map(({ id: sourceId, ...source }) => expect.objectContaining({
    ...source, x: source.x + movement.x, y: source.y + movement.y,
  }));
  await expect.poll(async () => (await readObjects()).slice(sources.length)).toEqual(expected);
  expect((await readObjects()).slice(0, sources.length)).toEqual(before.objects);
  // Le serveur peut répondre avant que Playwright n’ait signalé le message envoyé.
  await expect.poll(() => writes).toEqual(['op-batch-create-rich-text']);
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(readObjects).toEqual(before.objects);
  await expect(page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+Shift+z');
  await expect.poll(async () => (await readObjects()).slice(sources.length)).toEqual(expected);
});

test('losing editing rights during an Alt drag cancels the note copy', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire Alt'), registerByApi(editor, 'Éditeur Alt')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Source protégée', x: -180, y: -70, w: 160, h: 160 };
    const boardId = await makeBoard(page, 'Droits de duplication', [note]);
    await grantByApi(page, boardId, email, 'editor');
    const { canvas, view, writes } = await openBoard(editor, boardId);
    const before = await snapshot(page, boardId);
    const position = await positionAt(canvas, view(), { x: note.x + 70, y: note.y + 60 });
    const box = await canvas.boundingBox();
    await editor.keyboard.down('Alt');
    try {
      await editor.mouse.move(box.x + position.x, box.y + position.y);
      await editor.mouse.down();
      await editor.mouse.move(box.x + position.x + 220, box.y + position.y + 100, { steps: 4 });
      await grantByApi(page, boardId, email, 'viewer');
      await expect(editor.getByText('Lecture seule', { exact: true })).toBeVisible();
      await editor.mouse.up();
    } finally { await editor.keyboard.up('Alt'); }
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('Alt drag keeps the entire selection inside a fixed canvas with its outside hidden', async ({ page }) => {
  await registerByApi(page, 'Duplication avec limites');
  const note = x => ({ id: randomUUID(), type: 'sticky', text: 'Source', x, y: -70, w: 130, h: 120 });
  const sources = [note(-245), { ...note(-60), rotation: 45, rotationActive: true }];
  const boardId = await makeBoard(page, 'Canevas fini', sources);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${boardId}`)).json();
  const bounded = await page.request.patch(`/api/boards/${boardId}/appearance/canvas-bounds`, {
    headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 600, height: 1200 }, draftScope },
  });
  expect(bounded.status()).toBe(200);
  const { canvas, view, writes } = await openBoard(page, boardId);
  await expect(page.getByRole('button', { name: 'Fermer le volet', exact: true })).toHaveCount(0);
  const before = await snapshot(page, boardId);
  const first = await positionAt(canvas, view(), { x: -180, y: -30 });
  const second = await positionAt(canvas, view(), { x: 0, y: -30 });
  const destination = await positionAt(canvas, view(), { x: -180 + 219, y: -30 + 42 });
  const box = await canvas.boundingBox();
  await canvas.click({ position: first });
  await canvas.click({ position: second, modifiers: ['Shift'] });
  await page.keyboard.down('Alt');
  try {
    await page.mouse.move(box.x + first.x, box.y + first.y);
    await page.mouse.down();
    await page.mouse.move(box.x + destination.x, box.y + destination.y, { steps: 4 });
    await page.mouse.up();
  } finally { await page.keyboard.up('Alt'); }
  await expect(page.getByText('Placez toute la copie dans les limites visibles du tableau.', { exact: true })).toBeVisible();
  expect(await snapshot(page, boardId)).toEqual(before);
  expect(writes).toEqual([]);
});

test('the keyboard opens the background or selected object menu and Escape restores canvas focus', async ({ page }) => {
  await registerByApi(page, 'Camille Clavier');
  const shape = rectangle('Repère clavier', -100);
  const boardId = await makeBoard(page, 'Menu contextuel au clavier', [shape]);
  const { canvas, view, writes } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);

  await canvas.press('Shift+F10');
  const boardMenu = boardActions(page);
  await expect(boardMenu).toBeVisible();
  const items = boardMenu.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(boardMenu.getByRole('menuitem', { name: 'Importer', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(boardMenu).toHaveCount(0);
  await expect(canvas).toBeFocused();

  const box = await canvas.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport).toBeTruthy();
  // The target leaves room for less than the menu's width. A tiny movement remains a click.
  await page.mouse.move(box.x + box.width - 18, box.y + box.height * .35);
  await page.mouse.down({ button: 'right' });
  try { await page.mouse.move(box.x + box.width - 16, box.y + box.height * .35 + 1); }
  finally { await page.mouse.up({ button: 'right' }); }
  await expect(boardMenu).toBeVisible();
  const menuBounds = await boardMenu.boundingBox();
  expect(menuBounds).toBeTruthy();
  expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(viewport.width);
  expect(menuBounds.y + menuBounds.height).toBeLessThanOrEqual(viewport.height);
  expect(view()).toMatchObject({ x: 0, y: 0, zoom: 1 });
  await page.keyboard.press('Escape');

  await canvas.click({ position: await positionAt(canvas, view(), { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 }) });
  await canvas.press('Shift+F10');
  const selectionMenu = objectActions(page);
  await expect(selectionMenu).toBeVisible();
  await expect(selectionMenu.locator('[role="menuitem"]:focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(selectionMenu).toHaveCount(0);
  await expectBoardFocused(page);
  expect(await snapshot(page, boardId)).toEqual(before);
  expect(writes).toEqual([]);
});

test('accessible canvas objects are navigable in layer order with focus retained', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Navigation objets'), registerByApi(reader, 'Lecture objets')]);
    const front = { ...rectangle('Repère du premier plan', 260), layer: 15 };
    const back = { ...rectangle('Repère du fond', -300), layer: -3 };
    const middle = rectangle('Repère intermédiaire', 20);
    const invisible = { ...rectangle('Repère transparent', 440), opacity: 0, layer: 100 };
    const boardId = await makeBoard(page, 'Objets au clavier', [front, back, middle, invisible]);
    await grantByApi(page, boardId, email, 'viewer');
    const before = await snapshot(page, boardId);
    const { canvas, view, writes } = await openBoard(reader, boardId);
    const plan = await openBoardSearch(reader);
    const row = object => plan.getByRole('button', { name: object.text + ' Rectangle', exact: true });
    await canvas.press('Control+Enter');
    await expect(boardActions(reader)).toBeVisible();
    await reader.keyboard.press('Escape');

    for (const [shortcut, expected] of [['Alt+Home', back], ['Alt+ArrowRight', middle], ['Alt+End', front],
      ['Alt+ArrowRight', back], ['Alt+ArrowLeft', front]]) {
      await canvas.press(shortcut);
      await expect(row(expected)).toHaveClass('is-selected');
      await expect.poll(async () => view().x - (await freeCenter(canvas, { x: expected.x + expected.w / 2, y: 0 })).x).toBeCloseTo(0, 0);
      await expect(canvas).toBeFocused();
    }
    await canvas.press('Meta+Enter');
    await expect(objectActions(reader)).toBeVisible();
    await expect(objectActions(reader).locator('[role="menuitem"]:focus')).toHaveCount(1);
    await reader.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    const currentView = view();
    const query = plan.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await query.focus();
    expect(await query.evaluate(input => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowLeft', altKey: true, cancelable: true, bubbles: true,
    })))).toBe(true);
    await expect(query).toBeFocused();
    expect(view()).toEqual(currentView);
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('a reader browses visible object types and can announce the focused selection without editing', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Navigation types'), registerByApi(reader, 'Lecture des types')]);
    const back = { ...rectangle('Forme du fond', -360), layer: -3 };
    const note = { id: randomUUID(), type: 'sticky', text: 'Note du parcours', x: -110, y: 120, w: 170, h: 110, layer: -2 };
    const front = { ...rectangle('Forme de premier plan', 80), layer: 6 };
    const label = { id: randomUUID(), type: 'text', text: 'Titre du parcours', x: 280, y: 100, w: 160, h: 70, layer: 8 };
    const hidden = { id: randomUUID(), type: 'ellipse', text: 'Ellipse invisible', x: 400, y: -70, w: 110, h: 80, opacity: 0, layer: 100 };
    const boardId = await makeBoard(page, 'Types et annonce au clavier', [front, hidden, back, label, note]);
    await grantByApi(page, boardId, email, 'viewer');
    const before = await snapshot(page, boardId);
    const { canvas, view, writes } = await openBoard(reader, boardId);
    const live = reader.getByTestId('canvas-object-announcement');
    const plan = await openBoardSearch(reader);
    const row = (object, type) => plan.getByRole('button', { name: object.text + ' ' + type, exact: true });

    await canvas.press('Alt+KeyD');
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await expect(live).toHaveText('Aucun objet accessible sélectionné.');
    const chip = reader.getByTestId('walked-kind');
    // Alt et une flèche verticale choisissent un type, sans bouger ; les flèches horizontales ne passent plus que par lui.
    const steps = [['Alt+ArrowRight', back, 'Rectangle'], ['Alt+ArrowDown', 'Post-it'], ['Alt+ArrowRight', note, 'Post-it'], ['Alt+ArrowRight', note, 'Post-it'],
      ['Alt+ArrowDown', 'Textes'], ['Alt+ArrowRight', label, 'Texte'], ['Alt+ArrowDown', 'Formes'], ['Alt+ArrowRight', back, 'Rectangle'],
      ['Alt+ArrowRight', front, 'Rectangle'], ['Alt+ArrowLeft', back, 'Rectangle'], ['Alt+ArrowUp', 'Textes'], ['Alt+End', label, 'Texte'],
      ['Alt+ArrowUp', 'Post-it'], ['Alt+Home', note, 'Post-it']];
    let reached;
    for (const [shortcut, expected, type] of steps) {
      await canvas.press(shortcut);
      if (!type) {
        await expect(chip.locator('strong')).toHaveText(expected);
        await expect(live).toHaveText(new RegExp(`^${expected}, [12] objets?\\.`, 'u'));
      } else reached = [expected, type];
      await expect(row(...reached)).toHaveClass('is-selected');
      if (type) await expect(live).toHaveText(announced(type, expected.text));
      await expect.poll(async () => view().x - (await freeCenter(canvas, { x: reached[0].x + reached[0].w / 2, y: 0 })).x).toBeCloseTo(0, 0);
      await expect(canvas).toBeFocused();
    }
    // Échap rend tous les types au parcours avant de désélectionner.
    await canvas.press('Escape');
    await expect(chip).toHaveCount(0);
    await expect(live).toHaveText('Tous les objets.');
    await expect(row(note, 'Post-it')).toHaveClass('is-selected');

    const currentView = view();
    await canvas.press('Alt+KeyD');
    await expect(live).toHaveText(announced('Post-it', 'Note du parcours'));
    await live.locator('span').evaluate(node => { node.dataset.beforeSecondAnnouncement = 'true'; });
    await canvas.press('Alt+KeyD');
    await expect(live.locator('[data-before-second-announcement]')).toHaveCount(0);
    await expect(live).toHaveText(announced('Post-it', 'Note du parcours'));
    await expect(canvas).toBeFocused();
    await live.locator('span').evaluate(node => { node.dataset.beforeMenuAnnouncement = 'true'; });
    await canvas.press('Control+Enter');
    const selectionMenu = objectActions(reader);
    const menuActivity = await contextCommand(selectionMenu, 'Activité de l’objet');
    const menuAnnouncement = await contextCommand(selectionMenu, 'Annoncer la sélection');
    await expect(menuActivity).toBeVisible();
    await reader.keyboard.press('a');
    await expect(menuActivity).toBeFocused();
    await reader.keyboard.press('a');
    await expect(menuAnnouncement).toBeFocused();
    await reader.keyboard.press('Enter');
    await expect(live.locator('[data-before-menu-announcement]')).toHaveCount(0);
    await expect(live).toHaveText(announced('Post-it', 'Note du parcours'));
    await expect(objectActions(reader)).toHaveCount(0);
    await expect(canvas).toBeFocused();
    await canvas.click({ button: 'right', position: await positionAt(canvas, view(), { x: note.x + note.w / 2, y: note.y + note.h / 2 }) });
    await expect(objectActions(reader)).toBeVisible();
    await expect(await contextCommand(objectActions(reader), 'Activité de l’objet')).toBeVisible();
    await expect(menuAnnouncement).toHaveCount(0);
    await closeMenu(objectActions(reader));
    const query = plan.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await query.focus();
    expect(await query.evaluate(input => ['d', 'ArrowDown'].every(key => input.dispatchEvent(new KeyboardEvent('keydown', {
      key, altKey: true, cancelable: true, bubbles: true,
    }))))).toBe(true);
    await expect(query).toBeFocused();
    expect(view()).toEqual(currentView);
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('a reader returns to the canvas from the outline and pans without writing', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Navigation clavier'), registerByApi(reader, 'Lecture clavier')]);
    const object = rectangle('Repère en lecture', -100);
    const boardId = await makeBoard(page, 'Navigation clavier en lecture seule', [object]);
    await grantByApi(page, boardId, email, 'viewer');
    const before = await snapshot(page, boardId);
    const { canvas, view, writes } = await openBoard(reader, boardId);

    await canvas.press('Control+f');
    const search = reader.getByRole('searchbox', { name: 'Rechercher un objet' });
    await expect(search).toBeFocused();
    await search.press('Alt+Equal');
    await expect(search).toBeFocused();
    const filter = searchChoice(reader, 'Type', 'Formes');
    await filter.focus();
    await filter.press('Alt+Equal');
    await expect(canvas).toBeFocused();
    await openShortcuts(reader);
    // La liste reste à côté du tableau : la même touche en revient, sans la fermer.
    await shortcutsPanel(reader).getByRole('button', { name: 'Fermer le volet', exact: true }).press('Alt+Equal');
    await expect(canvas).toBeFocused();
    await expect(shortcutsPanel(reader)).toBeVisible();
    await canvas.press('?');
    await expect(shortcutsPanel(reader)).toHaveCount(0);

    await canvas.click({ position: await positionAt(canvas, view(), { x: object.x + 60, y: object.y + 60 }) });
    await canvas.press('ArrowRight');
    await expect.poll(() => view().x).toBeCloseTo(48, 0);
    await canvas.press('Shift+ArrowUp');
    await expect.poll(() => view().y).toBeCloseTo(-144, 0);
    expect(view().zoom).toBe(1);

    await canvas.press('Shift+F10');
    await expect(objectActions(reader)).toBeVisible();
    await reader.keyboard.press('Escape');
    expect(await snapshot(page, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('the owner keeps the object keyboard step after navigating with arrows', async ({ page }) => {
  await registerByApi(page, 'Cadrage et déplacement clavier');
  const movable = rectangle('Repère déplaçable', -150);
  const locked = { ...rectangle('Repère verrouillé', 140), locked: true };
  const boardId = await makeBoard(page, 'Navigation clavier et pas objet', [movable, locked]);
  const { canvas, view, writes } = await openBoard(page, boardId);

  await canvas.press('ArrowLeft');
  await expect.poll(() => view().x).toBeCloseTo(-48, 0);
  await canvas.click({ position: await positionAt(canvas, view(), { x: locked.x + 60, y: locked.y + 60 }) });
  await canvas.press('Shift+ArrowDown');
  await expect.poll(() => view().y).toBeCloseTo(144, 0);
  const initialView = view();
  expect(writes).toEqual([]);

  await canvas.click({ position: await positionAt(canvas, view(), { x: movable.x + 60, y: movable.y + 60 }) });
  const bold = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }).getByRole('button', { name: 'Gras', exact: true });
  await bold.focus();
  await expect(bold).toBeFocused();
  await page.keyboard.press('Alt+Equal');
  await expectBoardFocused(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await snapshot(page, boardId)).objects.find(object => object.id === movable.id)?.x).toBe(movable.x + 1);
  await canvas.press('Shift+ArrowUp');
  await expect.poll(async () => (await snapshot(page, boardId)).objects.find(object => object.id === movable.id)?.y).toBe(movable.y - 10);
  expect(view()).toEqual(initialView);
  expect((await snapshot(page, boardId)).objects.find(object => object.id === locked.id)).toMatchObject({
    x: locked.x, y: locked.y, locked: true,
  });
});

test('right-drag over objects only pans the camera and leaves the canvas unselected', async ({ page }) => {
  await registerByApi(page, 'Lou Caméra');
  const first = rectangle('Objet sous le départ', -275);
  const second = rectangle('Objet traversé', 85);
  const boardId = await makeBoard(page, 'Glisser droit sans édition', [first, second]);
  const { canvas, view, writes } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  const initial = view();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const start = await positionAt(canvas, initial, { x: first.x + 70, y: first.y + 75 });
  const end = await positionAt(canvas, initial, { x: second.x + 62, y: second.y + 51 });
  await page.mouse.move(box.x + start.x, box.y + start.y);
  await page.mouse.down({ button: 'right' });
  try {
    await expect(boardActions(page)).toHaveCount(0);
    await expect(objectActions(page)).toHaveCount(0);
    await page.mouse.move(box.x + end.x, box.y + end.y, { steps: 9 });
    await expect.poll(() => view().x).toBeLessThan(initial.x - 100);
    await expect(boardActions(page)).toHaveCount(0);
    await expect(objectActions(page)).toHaveCount(0);
  } finally { await page.mouse.up({ button: 'right' }); }
  expect(view().zoom).toBeCloseTo(initial.zoom, 4);
  await expect(boardActions(page)).toHaveCount(0);
  await expect(objectActions(page)).toHaveCount(0);

  await canvas.press('Shift+F10');
  await expect(boardActions(page)).toBeVisible();
  await expect(objectActions(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await snapshot(page, boardId)).toEqual(before);
  expect(writes).toEqual([]);
});

test('Shift locks a free drag to one axis and still toggles selection on a click', async ({ page }) => {
  await registerByApi(page, 'Déplacement au clavier');
  const shape = rectangle('Repère à déplacer', -140);
  const boardId = await makeBoard(page, 'Déplacements sur un axe', [shape]);
  const { canvas, view } = await openBoard(page, boardId);
  const box = await canvas.boundingBox();
  const target = async (x, y) => {
    const point = await positionAt(canvas, view(), { x: x + 80, y: y + 50 });
    return { x: box.x + point.x, y: box.y + point.y };
  };
  const from = await target(shape.x, shape.y);
  await page.mouse.click(from.x, from.y);
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 100, from.y + 43, { steps: 4 });
    await page.mouse.up();
  } finally { await page.keyboard.up('Shift'); }
  const x = shape.x + 100;
  await expect.poll(async () => (await snapshot(page, boardId)).objects[0]).toMatchObject({ x, y: shape.y });

  const moved = await target(x, shape.y);
  await page.mouse.move(moved.x, moved.y);
  await page.mouse.down();
  await page.mouse.move(moved.x + 22, moved.y + 120, { steps: 4 });
  await page.keyboard.down('Shift');
  try { await page.mouse.up(); }
  finally { await page.keyboard.up('Shift'); }
  const y = shape.y + 120;
  await expect.poll(async () => (await snapshot(page, boardId)).objects[0]).toMatchObject({ x, y });

  const selected = await target(x, y);
  await page.keyboard.down('Shift');
  try { await page.mouse.click(selected.x, selected.y); }
  finally { await page.keyboard.up('Shift'); }
  await canvas.press('Shift+F10');
  await expect(boardActions(page)).toBeVisible();
});

test('a reader can open the contextual actions without acquiring any board mutation', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Hôte Lecture');
  const shape = rectangle('Repère visiteur', -128);
  const boardId = await makeBoard(page, 'Droits du menu contextuel', [shape]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Alex Lecture');
    await grantByApi(page, boardId, email, 'viewer');
    const { canvas, view, writes } = await openBoard(reader, boardId);
    const before = await snapshot(reader, boardId);

    await rightAt(canvas, view(), { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 });
    const selectionMenu = objectActions(reader);
    await expect(selectionMenu).toBeVisible();
    await expect(action(selectionMenu, 'Dupliquer')).toHaveCount(0);
    await expect(action(selectionMenu, 'Supprimer')).toHaveCount(0);
    await reader.keyboard.press('Escape');

    await rightAt(canvas, view(), { x: -250, y: -125 });
    const boardMenu = boardActions(reader);
    await expect(boardMenu).toBeVisible();
    await expect(await contextCommand(boardMenu, 'Ajouter un post-it')).toHaveCount(0);
    await expect(action(boardMenu, 'Coller ici')).toHaveCount(0);
    await expect(action(boardMenu, 'Tout afficher')).toBeEnabled();
    await reader.keyboard.press('Escape');
    await expect(reader.getByTestId('canvas-text-editor')).toHaveCount(0);
    expect(await snapshot(reader, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});


test('the native clipboard pastes a copied sticky and a PNG at the contextual pointer', async ({ page, context, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Cette recette accorde les permissions natives de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  await registerByApi(page, 'Anne Presse-papiers');
  const original = { id: randomUUID(), type: 'sticky', text: 'Témoin synthétique du presse-papiers',
    x: -258, y: -143, w: 156, h: 106, color: '#f7d96c' };
  const boardId = await makeBoard(page, 'Copier puis coller ici', [original]);
  const { canvas, view } = await openBoard(page, boardId);
  const loaded = (await snapshot(page, boardId)).objects[0];

  await rightAt(canvas, view(), { x: loaded.x + loaded.w / 2, y: loaded.y + loaded.h / 2 });
  await (await contextCommand(objectActions(page), 'Copier')).click();
  await expect(page.getByText('Sélection copiée.', { exact: true })).toBeVisible();

  const notePoint = { x: 168, y: -106 };
  await rightAt(canvas, view(), notePoint);
  await action(boardActions(page), 'Coller ici').click();
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(2);
  const duplicate = (await snapshot(page, boardId)).objects.find(object => object.id !== loaded.id);
  expect(duplicate).toMatchObject({ type: 'sticky', text: loaded.text, color: loaded.color, w: loaded.w, h: loaded.h });
  expect(Math.abs(duplicate.x + duplicate.w / 2 - notePoint.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(duplicate.y + duplicate.h / 2 - notePoint.y)).toBeLessThanOrEqual(1);

  await page.evaluate(async () => {
    const source = document.createElement('canvas');
    source.width = 64;
    source.height = 32;
    const context = source.getContext('2d');
    context.fillStyle = '#226e91';
    context.fillRect(0, 0, 64, 32);
    const png = await new Promise(resolve => source.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('Le témoin PNG n’a pas pu être produit.');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  });

  const imagePoint = { x: 102, y: 134 };
  await rightAt(canvas, view(), imagePoint);
  await action(boardActions(page), 'Coller ici').click();
  await expect.poll(async () => (await snapshot(page, boardId)).objects).toHaveLength(3);
  const image = (await snapshot(page, boardId)).objects.find(object => object.type === 'image');
  expect(image).toMatchObject({ w: 64, h: 32, url: expect.stringMatching(/^data:image\//u) });
  expect(Math.abs(image.x + image.w / 2 - imagePoint.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(image.y + image.h / 2 - imagePoint.y)).toBeLessThanOrEqual(1);
});

test('un sous-menu fermé sous une souris immobile n’en ouvre pas un autre', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Souris Immobile');
  const id = await makeBoard(page, 'Menus étroits', [{ id: randomUUID(), type: 'rect', x: 0, y: 0, w: 160, h: 120, text: 'Forme' }]);
  const { canvas, view } = await openBoard(page, id);
  await rightAt(canvas, view(), { x: 20, y: 20 });
  const menu = page.getByRole('menu').first();
  await expect(menu).toBeVisible();
  await page.clock.install();
  // Le sous-menu couvre le menu faute de place : la souris repose sur l’entrée qu’il cache.
  const resting = action(menu, 'Verrouiller'), opened = action(menu, 'Organiser');
  await resting.hover();
  await page.clock.runFor(1_000);
  await expect(page.getByRole('menu', { name: 'Verrouiller', exact: true })).toBeVisible();
  await opened.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Organiser', exact: true })).toBeVisible();
  const box = await resting.boundingBox(), over = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(over.x + 1, over.y);
  await expect.poll(() => resting.evaluate(entry => entry.matches(':hover'))).toBe(false);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => resting.evaluate(entry => entry.matches(':hover'))).toBe(true);
  await page.clock.runFor(1_000);
  await expect(page.getByRole('menu')).toHaveCount(1);
  await expect(opened).toBeFocused();

  // Un vrai mouvement l’ouvre toujours.
  await page.mouse.move(over.x + 3, over.y);
  await page.clock.runFor(1_000);
  await expect(page.getByRole('menu', { name: 'Verrouiller', exact: true })).toBeVisible();
});
