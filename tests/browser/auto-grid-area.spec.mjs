import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const viewport = { width: 1440, height: 900 };
const startView = { x: 360, y: 240, zoom: 1 };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const object = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });
const centre = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });

test.use({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });

// Vue annoncée par chaque page : l’ajout d’une zone recentre légèrement le tableau.
const views = new WeakMap();

async function openBoard(page, boardId, objectId) {
  let publishedView;
  const observeView = socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view } = JSON.parse(String(payload));
      if (type === 'view') views.set(page, publishedView = view);
    });
  };
  page.on('websocket', observeView);
  const sameBoard = objectId && new URL(page.url()).searchParams.get('board') === boardId;
  await page.goto(`/?board=${boardId}${objectId ? '#object=' + objectId : ''}`);
  if (sameBoard) await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (!objectId) await expect.poll(() => publishedView).toMatchObject(startView);
  return page.getByTestId('board-canvas');
}

async function fixture(page, reader, objects) {
  const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Grille'), registerByApi(reader, 'Camille Lecture')]);
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Disposition de recette', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
  await grantByApi(page, board.id, readerEmail, 'viewer');
  const [canvas] = await Promise.all([openBoard(page, board.id), openBoard(reader, board.id)]);
  return { id: board.id, path, canvas };
}

async function scene(page, board) {
  const response = await page.request.get(board.path);
  expect(response.status()).toBe(200);
  const snapshot = await response.json();
  return { ...snapshot, objects: new Map(snapshot.objects.map(entry => [entry.id, entry])) };
}

async function canvasPoint(canvas, { x, y }) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const view = views.get(canvas.page());
  return { x: box.x + box.width / 2 + x - view.x, y: box.y + box.height / 2 + y - view.y };
}

async function drag(page, canvas, from, to) {
  const [start, end] = await Promise.all([canvasPoint(canvas, from), canvasPoint(canvas, to)]);
  expect(await canvas.evaluate((surface, point) => document.elementFromPoint(point.x, point.y) === surface, start)).toBe(true);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  try { await page.mouse.move(end.x, end.y, { steps: 6 }); }
  finally { await page.mouse.up(); }
}

const width = page => page.getByRole('spinbutton', { name: 'Largeur', exact: true });
const height = page => page.getByRole('spinbutton', { name: 'Hauteur', exact: true });

async function gridState(reader, board, grid, notes, width) {
  const columns = Math.floor((width - 40 + 24) / (164 + 24));
  const rows = Math.ceil(notes.length / columns);
  const expected = notes.map((note, index) => ({ id: note.id, type: 'sticky', frameParentId: grid.id,
    x: grid.x + 20 + index % columns * (note.w + 24),
    y: grid.y + 20 + Math.floor(index / columns) * (note.h + 24), w: note.w, h: note.h }));
  await expect.poll(async () => {
    const { objects } = await scene(reader, board);
    return { frame: objects.get(grid.id), notes: notes.map(note => objects.get(note.id)) };
  }).toMatchObject({ frame: { id: grid.id, x: grid.x, y: grid.y, w: width, h: Math.max(80, 40 + rows * 60 + (rows - 1) * 24),
    gridArea: { version: 1, noteIds: notes.map(note => note.id) } }, notes: expected });
  return scene(reader, board);
}

test('a member creates a blank grid, drops and reorders notes, compacts on exit and restores with one undo', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const notes = [
      object('sticky', 'Idée A', -125, 102, 164, 60),
      object('sticky', 'Idée B', -125, 240, 164, 60),
      object('sticky', 'Idée C', -125, 379, 164, 60),
    ];
    const freeform = object('frame', 'Zone libre', 670, 320, 175, 140);
    const freeNote = object('sticky', 'Idée sans grille', 630, 67, 110, 53);
    const board = await fixture(page, reader, [...notes, freeNote, freeform]);
    const before = await scene(reader, board);
    expect(before.board.role).toBe('viewer');

    await button(page, 'Tableaux et zones').click();
    const createGrid = button(page.locator('#tables-panel'), 'Zone en grille');
    await expect(createGrid, 'Le panneau doit offrir la création d’une zone en grille').toBeVisible();
    await createGrid.click();
    const readGrid = async () => [...(await scene(reader, board)).objects.values()].find(item => item.gridArea?.version === 1);
    await expect.poll(readGrid).toMatchObject({ type: 'frame', text: 'Zone en grille', w: 420, h: 80,
      gridArea: { version: 1, noteIds: [] } });
    const grid = await readGrid();
    expect(before.objects.has(grid.id)).toBe(false);

    await openBoard(reader, board.id, grid.id);
    await showObjectProperties(reader, 'Disposition et position');
    await expect(width(reader)).toHaveValue('420');
    await expect(width(reader)).toBeDisabled();
    await expect(height(reader)).toHaveValue('80');
    for (const [index, note] of notes.entries()) {
      await drag(page, board.canvas, centre(note), { x: grid.x + [120, 310, 330][index], y: grid.y + 48 });
      await gridState(reader, board, grid, notes.slice(0, index + 1), 420);
    }
    await expect(height(reader)).toHaveValue('184');

    const ordered = await scene(reader, board);
    await drag(page, board.canvas, centre(ordered.objects.get(notes[2].id)), { x: grid.x + 38, y: grid.y + 42 });
    const reorderedNotes = [notes[2], notes[0], notes[1]];
    const reordered = await gridState(reader, board, grid, reorderedNotes, 420);

    const outside = { x: 63, y: 435 };
    await drag(page, board.canvas, centre(reordered.objects.get(notes[2].id)), outside);
    const compact = await gridState(reader, board, grid, notes.slice(0, 2), 420);
    const removed = compact.objects.get(notes[2].id);
    expect(removed.frameParentId ?? null).toBeNull();
    expect(Math.abs(centre(removed).x - outside.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(centre(removed).y - outside.y)).toBeLessThanOrEqual(1);
    await expect(height(reader)).toHaveValue('100');

    const undo = button(page, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    const restored = await gridState(reader, board, grid, reorderedNotes, 420);
    for (const item of [grid, ...notes]) expect(restored.objects.get(item.id)).toEqual(reordered.objects.get(item.id));
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(reader, 'Disposition et position');
    await expect(height(reader)).toHaveValue('184');
    await gridState(reader, board, grid, reorderedNotes, 420);

    const freeDestination = { x: freeform.x + 90, y: freeform.y + 73 };
    await drag(page, board.canvas, centre(freeNote), freeDestination);
    await expect.poll(async () => {
      const { objects } = await scene(reader, board);
      const item = objects.get(freeNote.id);
      const position = centre(item);
      return { parent: item.frameParentId, atDrop: Math.abs(position.x - freeDestination.x) <= 1
        && Math.abs(position.y - freeDestination.y) <= 1, frame: objects.get(freeform.id) };
    }).toEqual({ parent: freeform.id, atDrop: true, frame: before.objects.get(freeform.id) });

    const header = { x: grid.x + 210, y: grid.y + 2 };
    const title = await canvasPoint(board.canvas, header);
    await page.mouse.click(title.x, title.y);
    await showObjectProperties(page, 'Disposition et position');
    await expect(width(page)).toHaveValue('420');
    const east = { x: grid.x + 420, y: grid.y + 92 };
    const grip = await canvasPoint(board.canvas, east);
    await page.mouse.move(grip.x, grip.y);
    await expect(board.canvas).toHaveCSS('cursor', 'ew-resize');
    await drag(page, board.canvas, east, { x: east.x - 120, y: east.y + 24 });
    await gridState(reader, board, grid, reorderedNotes, 300);
    await expect(width(reader)).toHaveValue('300');
    await expect(height(reader)).toHaveValue('268');
    await expect(width(reader)).toBeDisabled();

    // L’auteur saisit une largeur après avoir reçu, comme l’observateur, celle de son glisser.
    await expect(width(page)).toHaveValue('300');
    await expect(width(page)).toBeEditable();
    await expect(height(page)).not.toBeEditable();
    await width(page).fill('420');
    await width(page).press('Tab');
    await gridState(reader, board, grid, reorderedNotes, 420);
    await expect(height(reader)).toHaveValue('184');

    await openBoard(page, board.id, notes[1].id);
    await showObjectProperties(page, 'Disposition et position');
    const up = button(page, 'Monter dans la zone');
    const down = button(page, 'Descendre dans la zone');
    const remove = button(page, 'Retirer de la zone');
    await expect(down).toBeDisabled();
    await expect(up).toBeEnabled();
    const mutation = board.path + '/grid-areas';
    let releaseFirstWrite;
    const firstWrite = new Promise(resolve => { releaseFirstWrite = resolve; });
    const writes = [];
    await page.route(url => url.pathname === mutation, async route => {
      if (route.request().method() === 'POST') {
        writes.push(route.request().postDataJSON());
        if (writes.length === 1) await firstWrite;
      }
      await route.continue();
    });
    try {
      await page.bringToFront();
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
      await up.focus();
      await expect(up).toBeFocused();
      await page.keyboard.press('Enter');
      await expect.poll(() => writes.length).toBe(1);
      await expect(up).toBeDisabled();
      await expect(up).toBeFocused();
      await expect(down).toBeDisabled();
      await expect(remove).toBeDisabled();
      // The focused action and adjacent controls stay reachable but cannot enqueue another write.
      await page.keyboard.press('Space');
      await page.keyboard.press('Tab');
      await expect(down).toBeFocused();
      await page.keyboard.press('Enter');
      releaseFirstWrite();
      await gridState(reader, board, grid, [notes[2], notes[1], notes[0]], 420);
      await expect(down).toBeEnabled();
      await expect(down).toBeFocused();
      await page.keyboard.press('Space');
      await gridState(reader, board, grid, reorderedNotes, 420);
      await expect(remove).toBeEnabled();
      await page.keyboard.press('Tab');
      await expect(remove).toBeFocused();
      await page.keyboard.press('Enter');
      const keyboardCompact = await gridState(reader, board, grid, [notes[2], notes[0]], 420);
      expect(keyboardCompact.objects.get(notes[1].id).frameParentId ?? null).toBeNull();
      await expect(height(reader)).toHaveValue('100');
      expect(writes).toHaveLength(3);
    } finally { releaseFirstWrite(); }

    const { user: readerAccount } = await (await reader.request.get('/api/auth/me')).json();
    await grantByApi(page, board.id, readerAccount.email, 'editor');
    await openBoard(reader, board.id, notes[0].id);
    await showObjectProperties(reader, 'Disposition et position');
    const readerRemove = button(reader, 'Retirer de la zone');
    await expect(readerRemove).toBeEnabled();
    await reader.bringToFront();
    await expect.poll(() => reader.evaluate(() => document.hasFocus())).toBe(true);
    await readerRemove.focus();
    await expect(readerRemove).toBeFocused();
    const beforeWithdrawal = await scene(reader, board);
    await grantByApi(page, board.id, readerAccount.email, 'viewer');
    await expect(button(reader, 'Monter dans la zone')).toHaveCount(0);
    await expect(button(reader, 'Descendre dans la zone')).toHaveCount(0);
    await expect(readerRemove).toHaveCount(0);
    await reader.keyboard.press('Enter');
    expect((await scene(reader, board)).revision).toBe(beforeWithdrawal.revision);
  } finally { await readerContext.close(); }
});

test('a pending deposit paints the grid slot locally and records one undo after confirmation', async ({ browser, baseURL }) => {
  const contextOptions = { baseURL, viewport, reducedMotion: 'reduce', serviceWorkers: 'block' };
  const editorContext = await browser.newContext(contextOptions);
  const readerContext = await browser.newContext(contextOptions);
  let allowCommit;
  let allowReceipt;
  const beforeCommit = new Promise(resolve => { allowCommit = resolve; });
  const beforeReceipt = new Promise(resolve => { allowReceipt = resolve; });
  try {
    const [page, reader] = await Promise.all([editorContext.newPage(), readerContext.newPage()]);
    const note = object('sticky', 'Idée en attente', -125, 102, 164, 60, { fill: '#d83b40' });
    const board = await fixture(page, reader, [note]);
    await button(page, 'Tableaux et zones').click();
    await button(page.locator('#tables-panel'), 'Zone en grille').click();
    const readGrid = async () => [...(await scene(reader, board)).objects.values()].find(item => item.gridArea?.version === 1);
    await expect.poll(readGrid).toMatchObject({ w: 420, h: 80, gridArea: { version: 1, noteIds: [] } });
    const grid = await readGrid();
    const ownerCanvas = await openBoard(page, board.id);
    const readerCanvas = reader.getByTestId('board-canvas');
    const before = await scene(reader, board);
    const undo = button(page, 'Annuler (Ctrl+Z)');
    const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
    await expect(undo).toBeDisabled();

    const points = [{ x: note.x + 17, y: note.y + 14 }, { x: grid.x + 37, y: grid.y + 34 }];
    const seesNote = canvas => canvas.evaluate((surface, { points, view }) => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const context = surface.getContext('2d');
      return points.map(({ x, y }) => {
        const px = Math.floor((surface.clientWidth / 2 + x - view.x) * ratio);
        const py = Math.floor((surface.clientHeight / 2 + y - view.y) * ratio);
        const [r, g, b, a] = context.getImageData(px, py, 1, 1).data;
        return r === 216 && g === 59 && b === 64 && a === 255;
      });
    }, { points, view: startView });
    await expect.poll(() => seesNote(ownerCanvas)).toEqual([true, false]);
    await expect.poll(() => seesNote(readerCanvas)).toEqual([true, false]);

    const mutation = board.path + '/grid-areas';
    let requestBody;
    let committedStatus;
    await editorContext.route(url => url.pathname === mutation, async route => {
      if (route.request().method() !== 'POST' || requestBody) return route.continue();
      requestBody = route.request().postDataJSON();
      await beforeCommit;
      const response = await route.fetch();
      committedStatus = response.status();
      await beforeReceipt;
      await route.fulfill({ response });
    });

    await drag(page, ownerCanvas, centre(note), { x: grid.x + 314, y: grid.y + 48 });
    await expect.poll(() => requestBody?.areas[0].next.noteIds).toEqual([note.id]);
    await expect.poll(() => seesNote(ownerCanvas)).toEqual([false, true]);
    // L’autre personne voit la note là où elle est lâchée ; sa place dans la grille vient avec l’enregistrement.
    await expect.poll(() => seesNote(readerCanvas)).toEqual([false, false]);
    expect((await scene(reader, board)).revision).toBe(before.revision);
    await expect(undo).toBeDisabled();

    allowCommit();
    await expect.poll(() => committedStatus).toBe(200);
    const committed = await gridState(reader, board, grid, [note], 420);
    expect(committed.revision).toBe(before.revision + 2);
    await expect.poll(() => seesNote(readerCanvas)).toEqual([false, true]);
    expect(await seesNote(ownerCanvas)).toEqual([false, true]);
    await expect(undo).toBeDisabled();

    allowReceipt();
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(async () => {
      const restored = await scene(reader, board);
      return { revision: restored.revision, frame: restored.objects.get(grid.id), note: restored.objects.get(note.id) };
    }).toEqual({ revision: before.revision + 4, frame: before.objects.get(grid.id),
      note: { ...before.objects.get(note.id), frameParentId: null } });
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();
    await expect.poll(() => seesNote(ownerCanvas)).toEqual([true, false]);
    await expect.poll(() => seesNote(readerCanvas)).toEqual([true, false]);
  } finally {
    allowCommit();
    allowReceipt();
    await Promise.all([editorContext.close(), readerContext.close()]);
  }
});
