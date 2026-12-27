import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, openBoardSearch, registerByApi as registerApiOnly, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const outline = page => page.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list');
const turquoise = '#bde9e1';
const yellow = '#fff1a5';

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

function observeCommits(page, path) {
  const events = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${path}/live`) return;
    socket.on('framereceived', ({ payload }) => {
      const event = JSON.parse(payload.toString());
      if (event.type === 'ops' || event.type === 'op') events.push(event);
    });
  });
  return events;
}

async function checkBatch(events, index, firstRevision, kinds) {
  await expect.poll(() => events.length).toBe(index + 1);
  expect(events[index].type).toBe('ops');
  expect(events[index].operations.map(commit => [commit.op.kind, commit.revision]))
    .toEqual(kinds.map((kind, index) => [kind, firstRevision + index]));
}

test('groups selected notes by fill, broadcasts one batch and restores them through board history', async ({ page: editor, request, browser, baseURL }) => {
  test.setTimeout(95_000);
  const viewerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const owner = { request };
    const viewer = await viewerContext.newPage();
    const [, editorEmail, viewerEmail] = await Promise.all([
      registerApiOnly(owner, 'Lou Responsable'), registerByApi(editor, 'Alix Édition'), registerByApi(viewer, 'Sam Lecture'),
    ]);
    const notes = [
      { id: randomUUID(), type: 'sticky', x: -250, y: -130, w: 146, h: 90, color: yellow, fill: turquoise, text: 'Préparer la séance', tags: ['Atelier'] },
      { id: randomUUID(), type: 'sticky', x: 35, y: -85, w: 170, h: 110, color: yellow, text: 'Réunir les retours' },
      { id: randomUUID(), type: 'sticky', x: -85, y: 165, w: 120, h: 95, color: turquoise, text: 'Comparer les idées' },
    ];
    const created = await request.post('/api/boards/import', { data: { name: 'Regrouper par couleur', objects: notes } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    const clusterPath = `${path}/note-color-clusters`;
    const open = `/?board=${board.id}`;
    await grantByApi(owner, board.id, editorEmail, 'editor');
    await grantByApi(owner, board.id, viewerEmail, 'viewer');
    const { user } = await (await editor.request.get('/api/auth/me')).json();
    const events = observeCommits(viewer, path);

    async function scene() {
      const response = await viewer.request.get(path);
      expect(response.ok()).toBe(true);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }

    async function submit(suffix, status, action) {
      const responsePromise = editor.waitForResponse(response => new URL(response.url()).pathname === `${clusterPath}${suffix}`
        && response.request().method() === 'POST');
      await action();
      const response = await responsePromise;
      expect(response.status()).toBe(status);
      expect(response.request().headers()['x-canevif-account']).toBe(user.id);
      return { input: response.request().postDataJSON(), data: await response.json() };
    }

    await Promise.all([editor.emulateMedia({ reducedMotion: 'reduce' }), viewer.goto(open)]);
    await editor.goto(open);
    for (const page of [editor, viewer]) await expect(page.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(viewer);
    await expect(outline(viewer).getByText(notes[0].text, { exact: true })).toBeVisible();
    const original = await scene();

    await editor.getByTestId('board-canvas').press('Control+a');
    await button(await showSelectionProperties(editor), 'Regrouper dans une zone').click();
    const dialog = editor.getByRole('dialog', { name: 'Regrouper des post-it', exact: true });
    const mode = dialog.getByRole('combobox', { name: 'Répartition des post-it', exact: true });
    const previewButton = button(dialog, 'Prévisualiser le regroupement');
    const apply = button(dialog, 'Créer les zones');
    await expect(mode).toHaveValue('manual');
    await mode.selectOption({ label: 'Par couleur' });
    const initial = await submit('/preview', 200, () => previewButton.click());
    expect(initial.input.titles).toBeNull();
    expect(new Set(initial.input.noteIds)).toEqual(new Set(notes.map(note => note.id)));
    expect(new Map(initial.data.preview.groups.map(group => [group.color, group.noteCount]))).toEqual(new Map([[turquoise, 2], [yellow, 1]]));
    const preview = dialog.getByRole('region', { name: 'Aperçu des zones', exact: true });
    await expect(preview.getByRole('heading', { name: 'Aperçu des zones', exact: true })).toBeFocused();
    await expect(preview.getByText('2 post-it', { exact: true })).toBeVisible();
    await expect(preview.getByText('1 post-it', { exact: true })).toBeVisible();
    const names = new Map([[turquoise, 'Préparation et idées'], [yellow, 'Retours à réunir']]);
    for (const [color, title] of names) {
      await preview.getByRole('textbox', { name: new RegExp(`^Titre pour la couleur ${color}\\b`, 'u') }).fill(` ${title} `);
    }
    await expect(apply).toHaveCount(0);
    const reviewed = await submit('/preview', 200, () => previewButton.click());
    expect(reviewed.input.requestId).not.toBe(initial.input.requestId);
    expect(new Map(reviewed.input.titles.map(({ color, title }) => [color, title]))).toEqual(names);
    expect(await scene()).toEqual(original);
    expect(events).toEqual([]);

    const { groups, notes: placements, token } = reviewed.data.preview;
    const committed = await submit('', 201, () => apply.click());
    expect(committed.input).toEqual({ ...reviewed.input, previewToken: token });
    const receipt = committed.data.receipt;
    const createKinds = ['create', 'create', 'update', 'update', 'update'];
    expect(receipt).toMatchObject({ frameIds: groups.map(({ frame }) => frame.id), firstRevision: original.revision + 1,
      lastRevision: original.revision + createKinds.length });
    await expect(dialog).toHaveCount(0);
    await checkBatch(events, 0, receipt.firstRevision, createKinds);
    const arranged = await scene();
    expect(arranged.revision).toBe(receipt.lastRevision);
    expect(arranged.objects).toHaveLength(5);
    const arrangedById = new Map(arranged.objects.map(object => [object.id, object]));
    const framesByColor = new Map(groups.map(group => [group.color, group.frame]));
    for (const [color, title] of names) {
      expect(arrangedById.get(framesByColor.get(color).id)).toMatchObject({ type: 'frame', text: title });
      await expect(outline(viewer).getByText(title, { exact: true })).toBeVisible();
    }
    const originalById = new Map(original.objects.map(object => [object.id, object]));
    expect(placements.some(note => note.x !== note.before.x || note.y !== note.before.y)).toBe(true);
    for (const { id, x, y, parentId, color } of placements) {
      const before = originalById.get(id);
      const frame = framesByColor.get(color);
      expect(color).toBe(before.fill ?? before.color);
      expect(parentId).toBe(frame.id);
      expect(arrangedById.get(id)).toEqual({ ...before, x, y, frameParentId: frame.id });
    }

    const undone = await submit('/history', 200, () => button(editor, 'Annuler (Ctrl+Z)').click());
    expect(undone.input).toMatchObject({ previousRequestId: receipt.requestId, direction: 'undo' });
    await checkBatch(events, 1, arranged.revision + 1, ['update', 'update', 'update', 'delete', 'delete']);
    const detached = await scene();
    expect(detached.revision).toBe(undone.data.receipt.lastRevision);
    expect(detached.objects.every(object => object.frameParentId == null)).toBe(true);
    expect(detached.objects.map(({ frameParentId, ...object }) => object)).toEqual(original.objects);

    const redone = await submit('/history', 200, () => button(editor, 'Rétablir (Ctrl+Maj+Z)').click());
    expect(redone.input).toMatchObject({ previousRequestId: undone.data.receipt.requestId, direction: 'redo' });
    const replacementIds = redone.data.receipt.frameIds;
    expect(replacementIds).toHaveLength(2);
    expect(replacementIds.every(id => !receipt.frameIds.includes(id))).toBe(true);
    await checkBatch(events, 2, detached.revision + 1, createKinds);
    const remapped = new Map(receipt.frameIds.map((id, index) => [id, replacementIds[index]]));
    const restored = await scene();
    expect(restored.revision).toBe(redone.data.receipt.lastRevision);
    expect(new Map(restored.objects.map(object => [object.id, object]))).toEqual(new Map(arranged.objects.map(object => {
      const id = remapped.get(object.id) ?? object.id;
      return [id, { ...object, id, ...(object.frameParentId && { frameParentId: remapped.get(object.frameParentId) }) }];
    })));
    await viewer.reload();
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(viewer);
    for (const title of names.values()) await expect(outline(viewer).getByText(title, { exact: true })).toBeVisible();
    expect(await scene()).toEqual(restored);
  } finally {
    await viewerContext.close();
  }
});
