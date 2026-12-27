import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { alwaysFirstVisit, chooseContextCommand, grantByApi, openBoardSearch, openCommandPalette, registerByApi as registerApiOnly, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

const actionLabel = 'Regrouper dans une zone';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialogOf = page => page.getByRole('dialog', { name: 'Regrouper des post-it', exact: true });
const titleOf = dialog => dialog.getByRole('textbox', { name: 'Titre de la zone', exact: true });
const previewOf = dialog => dialog.getByRole('region', { name: 'Aperçu de la zone', exact: true });
const confirmOf = dialog => button(dialog, 'Créer la zone');
const canvasOf = page => page.getByTestId('board-canvas');
const outlineOf = page => page.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list');
const undoOf = page => button(page, 'Annuler (Ctrl+Z)');
const redoOf = page => button(page, 'Rétablir (Ctrl+Maj+Z)');

const sceneNotes = () => [
  { id: randomUUID(), type: 'sticky', x: -240, y: -110, w: 150, h: 90, text: 'Écouter les retours', color: '#fff1a5', tags: ['Atelier'] },
  { id: randomUUID(), type: 'sticky', x: 35, y: -44, w: 165, h: 112, text: 'Comparer les idées', color: '#bde9e1' },
];

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

async function seedBoard(owner, peers) {
  const notes = sceneNotes();
  const imported = await owner.request.post('/api/boards/import', { data: { name: 'Regroupement collaboratif', objects: notes } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await owner.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  for (const [email, role] of peers) await grantByApi(owner, board.id, email, role);
  return { id: board.id, path, notes };
}

async function ready(page) {
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
}

async function enter(page, board) {
  await page.goto(`/?board=${board.id}`);
  await ready(page);
  await openBoardSearch(page);
  await expect(outlineOf(page).getByText(board.notes[0].text, { exact: true })).toBeVisible();
}

async function read(page, board) {
  const response = await page.request.get(board.path);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function readAt(page, board, revision) {
  await expect.poll(async () => (await read(page, board)).revision).toBe(revision);
  return read(page, board);
}

function observe(page, board) {
  const commits = [];
  page.on('websocket', ws => {
    if (new URL(ws.url()).pathname !== `${board.path}/live`) return;
    ws.on('framereceived', ({ payload }) => {
      const event = JSON.parse(payload.toString());
      if (event.type === 'ops' || event.type === 'op') commits.push(event);
    });
  });
  return commits;
}

async function postFrom(page, board, suffix, accountId, status, action) {
  const path = `${board.path}/note-clusters${suffix}`;
  const received = page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'POST');
  await action();
  const response = await received;
  expect(response.status()).toBe(status);
  expect(response.request().headers()['x-canevif-account']).toBe(accountId);
  return { request: response.request().postDataJSON(), body: await response.json() };
}

function checkCluster(scene, original, frame) {
  expect(scene.objects).toHaveLength(original.length + 1);
  expect(scene.objects.find(object => object.id === frame.id)).toEqual(frame);
  for (const note of original) {
    expect(scene.objects.find(object => object.id === note.id)).toEqual({ ...note, frameParentId: frame.id });
    expect(note.x).toBeGreaterThan(frame.x);
    expect(note.y).toBeGreaterThan(frame.y);
    expect(note.x + note.w).toBeLessThan(frame.x + frame.w);
    expect(note.y + note.h).toBeLessThan(frame.y + frame.h);
  }
}

async function checkBatch(events, index, revision, kinds) {
  await expect.poll(() => events.length).toBe(index + 1);
  expect(events[index].type).toBe('ops');
  expect(events[index].operations.map(({ op }) => op.kind)).toEqual(kinds);
  expect(events[index].operations.map(commit => commit.revision)).toEqual(kinds.map((_, offset) => revision + 1 + offset));
}

async function dragAtFixedView(page, point, delta) {
  const center = await canvasOf(page).evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return { x: bounds.left + element.clientWidth / 2, y: bounds.top + element.clientHeight / 2 };
  });
  const x = center.x + point.x, y = center.y + point.y;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try { await page.mouse.move(x + delta.x, y + delta.y, { steps: 5 }); }
  finally { await page.mouse.up(); }
}

test('an editor groups notes in one native frame, undoes and redoes it, and drags it with both children', async ({ page: editor, request, browser, baseURL }) => {
  test.setTimeout(95_000);
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const owner = { request };
    const reader = await readerContext.newPage();
    const [, editorEmail, readerEmail] = await Promise.all([
      registerApiOnly(owner, 'Noa Responsable'), registerByApi(editor, 'Léa Édition'), registerByApi(reader, 'Mina Lecture'),
    ]);
    const board = await seedBoard(owner, [[editorEmail, 'editor'], [readerEmail, 'viewer']]);
    const { user } = await (await editor.request.get('/api/auth/me')).json();
    const events = observe(reader, board);
    await editor.emulateMedia({ reducedMotion: 'reduce' });
    await alwaysFirstVisit(editor);
    await Promise.all([enter(editor, board), enter(reader, board)]);
    const original = await read(reader, board);
    expect(original.objects).toEqual(board.notes);

    await canvasOf(reader).press('Control+a');
    const readerProperties = await showSelectionProperties(reader);
    await expect(readerProperties.getByText('2 objets', { exact: true })).toBeVisible();
    await expect(button(readerProperties, actionLabel)).toHaveCount(0);
    await openBoardSearch(reader);

    await canvasOf(editor).press('Control+a');
    await button(await showSelectionProperties(editor), actionLabel).click();
    const dialog = dialogOf(editor);
    const title = titleOf(dialog);
    await expect(title).toHaveValue('Post-it regroupés');
    await expect(title).toBeFocused();
    await expect(confirmOf(dialog)).toHaveCount(0);
    const name = '  Idées à explorer  ';
    await title.fill(name);
    const preparation = await postFrom(editor, board, '/preview', user.id, 200, () => title.press('Enter'));
    expect(preparation.request.title).toBe(name.trim());
    expect(new Set(preparation.request.noteIds)).toEqual(new Set(board.notes.map(note => note.id)));
    const { preview } = preparation.body;
    expect(preview).toMatchObject({ noteCount: 2, frame: { type: 'frame', text: name.trim() } });
    expect(preview.frame.id).toBe(preparation.request.requestId);
    await expect(previewOf(dialog).getByText(name.trim(), { exact: true })).toBeVisible();
    await expect(previewOf(dialog).getByRole('heading', { name: 'Aperçu de la zone', exact: true })).toBeFocused();
    expect(await read(reader, board)).toEqual(original);
    expect(events).toEqual([]);
    await expect(outlineOf(reader).getByText(name.trim(), { exact: true })).toHaveCount(0);

    const committed = await postFrom(editor, board, '', user.id, 201, () => confirmOf(dialog).click());
    expect(committed.request).toEqual({ ...preparation.request, previewToken: preview.token });
    expect(committed.body.receipt).toMatchObject({ frameId: preview.frame.id, firstRevision: original.revision + 1, lastRevision: original.revision + 3 });
    await expect(dialog).toHaveCount(0);
    await checkBatch(events, 0, original.revision, ['create', 'update', 'update']);
    await expect(outlineOf(reader).getByText(name.trim(), { exact: true })).toBeVisible();
    const grouped = await readAt(reader, board, original.revision + 3);
    checkCluster(grouped, board.notes, preview.frame);

    const undone = await postFrom(editor, board, '/history', user.id, 200, () => undoOf(editor).click());
    expect(undone.request).toMatchObject({ direction: 'undo', previousRequestId: committed.body.receipt.requestId });
    expect(undone.body.receipt.lastRevision).toBe(grouped.revision + 3);
    await checkBatch(events, 1, grouped.revision, ['update', 'update', 'delete']);
    const detached = await readAt(reader, board, grouped.revision + 3);
    expect(detached.objects.every(note => note.frameParentId == null)).toBe(true);
    expect(detached.objects.map(({ frameParentId, ...note }) => note)).toEqual(board.notes);
    await expect(outlineOf(reader).getByText(name.trim(), { exact: true })).toHaveCount(0);
    await expect(undoOf(editor)).toBeDisabled();

    const repeated = await postFrom(editor, board, '/history', user.id, 200, () => redoOf(editor).click());
    expect(repeated.request).toMatchObject({ direction: 'redo', previousRequestId: undone.body.receipt.requestId });
    const newId = repeated.body.receipt.frameId;
    expect(newId).toBe(repeated.request.requestId);
    expect(newId).not.toBe(preview.frame.id);
    await checkBatch(events, 2, detached.revision, ['create', 'update', 'update']);
    const redone = await readAt(reader, board, detached.revision + 3);
    const frame = { ...preview.frame, id: newId };
    checkCluster(redone, board.notes, frame);

    // Reload restores the pinned view without moving any objects.
    await editor.reload();
    await ready(editor);
    await openBoardSearch(editor);
    await expect(outlineOf(editor).getByText(name.trim(), { exact: true })).toBeVisible();
    const delta = { x: 76, y: 48 };
    await dragAtFixedView(editor, { x: frame.x + frame.w / 2, y: frame.y + 2 }, delta);
    await checkBatch(events, 3, redone.revision, ['update', 'update', 'update']);
    const moved = await readAt(reader, board, redone.revision + 3);
    expect(moved.objects).toEqual(redone.objects.map(object => ({ ...object, x: object.x + delta.x, y: object.y + delta.y })));
    await undoOf(editor).click();
    await checkBatch(events, 4, moved.revision, ['update', 'update', 'update']);
    expect((await readAt(reader, board, moved.revision + 3)).objects).toEqual(redone.objects);
  } finally { await readerContext.close(); }
});

test('a remote move invalidates the preview while preserving the entered title for a new preview', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(75_000);
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await editorContext.newPage();
    await withoutGuides(editor);
    const [, editorEmail] = await Promise.all([registerByApi(owner, 'Noa Responsable'), registerByApi(editor, 'Léa Édition')]);
    const board = await seedBoard(owner, [[editorEmail, 'editor']]);
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    await Promise.all([enter(owner, board), enter(editor, board)]);
    const original = await read(owner, board);
    await canvasOf(owner).press('Control+a');
    await openCommandPalette(owner);
    const palette = owner.getByRole('dialog', { name: 'Actions', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une action', exact: true }).fill(actionLabel);
    await button(palette, actionLabel).click();
    const dialog = dialogOf(owner);
    const title = titleOf(dialog);
    const draft = 'Réunir les idées actualisées';
    await title.fill(draft);
    const preview = () => postFrom(owner, board, '/preview', user.id, 200, () => button(dialog, 'Prévisualiser le regroupement').click());
    const first = await preview();
    await expect(previewOf(dialog).getByText(draft, { exact: true })).toBeVisible();

    const [note] = board.notes;
    const delta = { x: -38, y: 30 };
    await dragAtFixedView(editor, { x: note.x + note.w / 2, y: note.y + note.h / 2 }, delta);
    const changed = await readAt(owner, board, original.revision + 1);
    expect(changed.objects).toEqual([{ ...note, x: note.x + delta.x, y: note.y + delta.y }, board.notes[1]]);
    const stale = await postFrom(owner, board, '', user.id, 409, () => confirmOf(dialog).click());
    expect(stale.body.code).toBe('note_cluster_changed');
    expect(stale.request).toEqual({ ...first.request, previewToken: first.body.preview.token });
    await expect(dialog.getByRole('alert')).toContainText('Prévisualisez de nouveau le regroupement');
    await expect(title).toHaveValue(draft);
    await expect(confirmOf(dialog)).toHaveCount(0);
    expect(await read(owner, board)).toEqual(changed);

    const fresh = await preview();
    expect(fresh.request.requestId).not.toBe(first.request.requestId);
    expect(fresh.request.title).toBe(draft);
    expect(fresh.body.preview.frame.x).toBe(first.body.preview.frame.x + delta.x);
    await expect(previewOf(dialog).getByText(draft, { exact: true })).toBeVisible();
    const committed = await postFrom(owner, board, '', user.id, 201, () => confirmOf(dialog).click());
    expect(committed.request).toEqual({ ...fresh.request, previewToken: fresh.body.preview.token });
    await expect(dialog).toHaveCount(0);
    const grouped = await readAt(editor, board, changed.revision + 3);
    checkCluster(grouped, changed.objects, fresh.body.preview.frame);
  } finally { await editorContext.close(); }
});
