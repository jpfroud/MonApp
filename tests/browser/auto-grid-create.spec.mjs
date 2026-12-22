import { expect, test } from '@playwright/test';
import { chooseContextCommand, createBoardByApi, grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const viewport = { width: 1440, height: 900 };
const startView = { x: 360, y: 240, zoom: 1 };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');

test.use({ viewport, reducedMotion: 'reduce' });

async function openBoard(page, boardId) {
  let publishedView;
  const observeView = socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view } = JSON.parse(String(payload));
      if (type === 'view') publishedView = view;
    });
  };
  page.on('websocket', observeView);
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => publishedView).toEqual(startView);
  return { canvas: page.getByTestId('board-canvas'), view: () => publishedView };
}

async function scene(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function canvasPoint(canvas, { x, y }, view = startView) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  return { x: box.x + box.width / 2 + (x - view.x) * view.zoom, y: box.y + box.height / 2 + (y - view.y) * view.zoom };
}

// Le centrage vise la surface que les barres et le volet laissent libre, pas le milieu du canevas.
async function freeCentreOffset(page) {
  return page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const canvas = box('[data-testid="board-canvas"]');
    const left = Math.ceil(box('.board-toolbar').right);
    const panel = box('.side-panel-column');
    const right = panel.width ? Math.floor(panel.left) : canvas.right;
    const top = box('.board-header').bottom;
    const bottom = box('.board-bottom').top;
    return { x: (left + right) / 2 - (canvas.left + canvas.right) / 2, y: (top + bottom) / 2 - (canvas.top + canvas.bottom) / 2 };
  });
}

async function openSelectionProperties(page, canvas) {
  await canvas.press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
}

async function doubleClickAt(page, canvas, position, view) {
  const point = await canvasPoint(canvas, position, view);
  expect(await canvas.evaluate((surface, coord) => document.elementFromPoint(coord.x, coord.y) === surface, point)).toBe(true);
  await page.mouse.dblclick(point.x, point.y);
}

test('a centered note shortcut obeys the grid layout and lock in the same path as double-click', async ({ page }) => {
  await registerByApi(page, 'Clavier dans sa grille');
  const boardId = await createBoardByApi(page, 'Format de post-it en grille');
  expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: startView })).status()).toBe(200);
  const { canvas } = await openBoard(page, boardId);
  await button(page, 'Tableaux et zones').click();
  await button(page, 'Zone en grille').click();
  const readGrid = async () => (await scene(page, boardId)).objects.find(item => item.gridArea?.version === 1);
  await expect.poll(readGrid).toMatchObject({ gridArea: { noteIds: [] } });
  const area = await readGrid();
  const initialProperties = await showObjectProperties(page, 'Disposition et position');
  await expect(initialProperties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('420');

  await canvas.press('Control+Alt+KeyX');
  const field = editor(page);
  await expect(field).toBeFocused();
  const readNote = async () => (await scene(page, boardId)).objects.find(item => item.type === 'sticky');
  const first = await readNote();
  await field.press('Escape');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(readNote).toBeUndefined();
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(readNote).toMatchObject({ id: first.id, frameParentId: area.id, w: 160, h: 160, shape: 'ellipse' });
  expect(first).toMatchObject({ x: area.x + 20, y: area.y + 20, text: '' });
  await expect.poll(readGrid).toMatchObject({ gridArea: { noteIds: [first.id] } });

  await openBoardSearch(page);
  await page.locator('.outline-list').getByRole('button', { name: /^Zone en grille/ }).click();
  const gridProperties = await showObjectProperties(page, 'Disposition et position');
  await expect(gridProperties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('420');
  const lock = page.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
  await lock.click();
  await expect.poll(readGrid).toMatchObject({ locked: true });
  const before = await scene(page, boardId);
  await canvas.press('Control+Alt+KeyN');
  await expect(page.getByText('Cette zone en grille est verrouillée.', { exact: true })).toBeVisible();
  expect((await scene(page, boardId)).revision).toBe(before.revision);
});

test('double-click creates a sticky at the grid slot, while an existing note and free background keep their own gestures', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Anne Saisie en grille'), registerByApi(reader, 'Camille Lecture')]);
    const boardId = await createBoardByApi(page, 'Saisie dans une zone');
    expect((await page.request.put(`/api/boards/${boardId}/start-view`, { data: startView })).status()).toBe(200);
    await grantByApi(page, boardId, readerEmail, 'viewer');
    const [{ canvas, view }] = await Promise.all([openBoard(page, boardId), openBoard(reader, boardId)]);
    expect((await scene(reader, boardId)).board.role).toBe('viewer');

    await button(page, 'Tableaux et zones').click();
    await button(page, 'Zone en grille').click();
    const readGrid = async () => (await scene(reader, boardId)).objects.find(item => item.gridArea?.version === 1);
    await expect.poll(readGrid).toMatchObject({ type: 'frame', w: 420, h: 80, gridArea: { version: 1, noteIds: [] } });
    const grid = await readGrid();
    const offset = await freeCentreOffset(page);
    await expect.poll(() => view().x).toBeCloseTo(grid.x + grid.w / 2 - offset.x, 1);
    await expect.poll(() => view().y).toBeCloseTo(grid.y + grid.h / 2 - offset.y, 1);
    const click = { x: grid.x + 300, y: grid.y + 43 };
    await doubleClickAt(page, canvas, click, view());
    const field = editor(page);
    await expect(field, 'Un double-clic dans la grille vide doit ouvrir le nouvel éditeur de post-it').toBeFocused();
    await expect(field).toHaveValue('');
    const slot = await canvasPoint(canvas, { x: grid.x + 20, y: grid.y + 20 }, view());
    const box = await field.boundingBox();
    expect(box).toBeTruthy();
    expect(Math.max(Math.abs(box.x - slot.x), Math.abs(box.y - slot.y)), 'L’éditeur doit s’ouvrir au premier emplacement de la grille').toBeLessThanOrEqual(2);

    const text = 'Idée saisie dans la grille';
    await field.fill(text);
    await expect(field).toHaveValue(text);
    await field.press('Control+Enter');
    await expect(field).toHaveCount(0);
    const readNotes = async () => (await scene(reader, boardId)).objects.filter(item => item.type === 'sticky');
    await expect.poll(readNotes).toMatchObject([{ text, frameParentId: grid.id, x: grid.x + 20, y: grid.y + 20 }]);
    const [note] = await readNotes();
    const ownerSnapshot = await scene(page, boardId);
    expect(ownerSnapshot.objects.find(item => item.id === note.id)?.text).toBe(text);
    await expect.poll(readGrid).toMatchObject({ h: note.h + 40, gridArea: { version: 1, noteIds: [note.id] } });
    const readerCanvas = reader.getByTestId('board-canvas');
    const readerPoint = await canvasPoint(readerCanvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 });
    await reader.mouse.click(readerPoint.x, readerPoint.y);
    await openSelectionProperties(reader, readerCanvas);
    const readerText = reader.getByRole('complementary', { name: 'Propriétés', exact: true })
      .getByRole('textbox', { name: 'Texte', exact: true });
    await expect(readerText).toHaveValue(text);
    await expect(readerText).not.toBeEditable();

    const confirmed = await scene(reader, boardId);
    await doubleClickAt(page, canvas, { x: note.x + note.w / 2, y: note.y + note.h / 2 }, view());
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(text);
    await field.press('Escape');
    await expect(field).toHaveCount(0);
    const afterEditGesture = await scene(reader, boardId);
    expect({ revision: afterEditGesture.revision, objects: afterEditGesture.objects }).toEqual({ revision: confirmed.revision, objects: confirmed.objects });

    await canvas.press('Escape');
    const resizePoint = await canvasPoint(canvas, { x: grid.x + 270, y: grid.y + note.h + 38 }, view());
    expect(await canvas.evaluate((surface, coord) => document.elementFromPoint(coord.x, coord.y) === surface, resizePoint)).toBe(true);
    await page.mouse.click(resizePoint.x, resizePoint.y);
    await openSelectionProperties(page, canvas);
    const gridProperties = await showObjectProperties(page, 'Disposition et position');
    const width = gridProperties.getByRole('spinbutton', { name: 'Largeur', exact: true });
    await expect(width).toHaveValue('420');
    await width.fill('320');
    await width.press('Tab');
    await expect.poll(readGrid).toMatchObject({ x: grid.x, y: grid.y, w: 320, gridArea: { version: 1, noteIds: [note.id] } });

    const undo = button(page, 'Annuler (Ctrl+Z)');
    const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(readGrid).toMatchObject({ w: 420, gridArea: { version: 1, noteIds: [note.id] } });
    expect(await readNotes()).toEqual([note]);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(readNotes).toMatchObject([{ id: note.id, text: '', frameParentId: grid.id }]);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(readNotes).toEqual([]);
    await expect.poll(readGrid).toMatchObject({ h: 80, gridArea: { version: 1, noteIds: [] } });
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect.poll(readNotes).toMatchObject([{ id: note.id, text: '', frameParentId: grid.id }]);
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect.poll(readNotes).toEqual([note]);
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect.poll(readGrid).toMatchObject({ x: grid.x, y: grid.y, w: 320, gridArea: { version: 1, noteIds: [note.id] } });
    expect(await readNotes()).toEqual([note]);

    await doubleClickAt(page, canvas, { x: -40, y: 382 }, view());
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    const outsideText = 'Idée libre hors de la grille';
    await field.fill(outsideText);
    await field.press('Control+Enter');
    await expect.poll(async () => {
      const notes = await readNotes();
      return { total: notes.length, grid: (await readGrid()).gridArea.noteIds,
        outsideParent: notes.find(item => item.text === outsideText)?.frameParentId ?? null,
        outsideCount: notes.filter(item => item.text === outsideText).length };
    }).toEqual({ total: 2, grid: [note.id], outsideParent: null, outsideCount: 1 });
    await expect(field).toHaveCount(0);

    await openBoardSearch(page);
    await page.locator('.outline-list').getByRole('button', { name: /^Zone en grille/ }).click();
    const lockedOffset = await freeCentreOffset(page);
    const lock = (await showObjectProperties(page)).getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    await lock.click();
    await expect.poll(readGrid).toMatchObject({ locked: true });
    await expect(lock).toBeChecked();
    const locked = await scene(reader, boardId);
    const lockedGrid = await readGrid();
    await expect.poll(() => view().y).toBeCloseTo(lockedGrid.y + lockedGrid.h / 2 - lockedOffset.y, 1);
    await doubleClickAt(page, canvas, click, view());
    await expect(field).toHaveCount(0);
    const afterLockedGesture = await scene(reader, boardId);
    expect({ revision: afterLockedGesture.revision, objects: afterLockedGesture.objects })
      .toEqual({ revision: locked.revision, objects: locked.objects });
  } finally { await readerContext.close(); }
});
