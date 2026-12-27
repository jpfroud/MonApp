import { expect, test } from '@playwright/test';
import { armTool, chooseContextCommand, createBoardByApi, grantByApi, openBoardSearch, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const authorName = 'Camille Rivière';

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

async function addNote(page, position, text) {
  await armTool(page, 'n');
  await page.getByTestId('board-canvas').click({ position });
  const input = page.getByTestId('canvas-text-editor');
  await input.fill(text);
  await input.press('Control+Enter');
}

test('separates two active homonyms and publishes neutral author titles unless the editor opts in', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(95_000);
  const peerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  const viewerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const [peer, viewer] = await Promise.all([peerContext.newPage(), viewerContext.newPage()]);
    const [, peerEmail, viewerEmail] = await Promise.all([
      registerByApi(owner, authorName), registerByApi(peer, authorName), registerByApi(viewer, 'Robin Lecture'),
    ]);
    const boardId = await createBoardByApi(owner, 'Répartition par auteur');
    const path = `/api/boards/${boardId}`;
    const open = `/?board=${boardId}`;
    await grantByApi(owner, boardId, peerEmail, 'editor');
    await grantByApi(owner, boardId, viewerEmail, 'viewer');
    const { user: ownerAccount } = await (await owner.request.get('/api/auth/me')).json();
    const { user: peerAccount } = await (await peer.request.get('/api/auth/me')).json();
    expect(ownerAccount.id).not.toBe(peerAccount.id);

    async function scene() {
      const response = await viewer.request.get(path);
      expect(response.ok()).toBe(true);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }

    async function submit(suffix, status, action) {
      const observed = owner.waitForResponse(response => new URL(response.url()).pathname === `${path}/note-author-clusters${suffix}`
        && response.request().method() === 'POST');
      await action();
      const response = await observed;
      expect(response.status()).toBe(status);
      expect(response.request().headers()['x-canevif-account']).toBe(ownerAccount.id);
      return { input: response.request().postDataJSON(), data: await response.json() };
    }

    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner.goto(open), peer.goto(open)]);
    for (const page of [owner, peer]) await expect(page.locator('#connection-status')).toContainText('En direct');
    await addNote(owner, { x: 600, y: 155 }, 'Préparer les exemples');
    await expect.poll(async () => (await scene()).objects.map(note => note.text)).toEqual(['Préparer les exemples']);
    await addNote(peer, { x: 905, y: 265 }, 'Relire la synthèse');
    await expect.poll(async () => (await scene()).objects.map(note => note.text)).toEqual(['Préparer les exemples', 'Relire la synthèse']);
    const original = await scene();

    const events = [];
    viewer.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${path}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(payload.toString());
        if (event.type === 'ops' || event.type === 'op') events.push(event);
      });
    });
    await viewer.goto(open);
    await expect(viewer.locator('#connection-status')).toContainText('En direct');

    await owner.getByTestId('board-canvas').press('Control+a');
    await button(await showSelectionProperties(owner), 'Regrouper dans une zone').click();
    const dialog = owner.getByRole('dialog', { name: 'Regrouper des post-it', exact: true });
    await dialog.getByRole('combobox', { name: 'Répartition des post-it', exact: true }).selectOption({ label: 'Par auteur' });
    const publish = dialog.getByRole('checkbox', { name: 'Inscrire les noms dans les titres', exact: true });
    const confirm = button(dialog, 'Créer les zones');
    const preview = dialog.getByRole('region', { name: 'Aperçu des zones par auteur', exact: true });
    const prepare = () => submit('/preview', 200, () => button(dialog, 'Prévisualiser le regroupement').click());
    await expect(publish).not.toBeChecked();
    await expect(publish).toHaveAccessibleDescription(/visibles dans les exports et les vues de lecture/u);
    const first = await prepare();
    expect(first.input.publishNames).toBe(false);
    expect(first.data.preview.groups.map(({ kind, displayName, frame, noteCount }) => [kind, displayName, frame.text, noteCount])).toEqual([
      ['active', authorName, 'Auteur 1', 1], ['active', authorName, 'Auteur 2', 1],
    ]);
    const publicPreview = JSON.stringify(first.data.preview);
    for (const accountId of [ownerAccount.id, peerAccount.id]) expect(publicPreview).not.toContain(accountId);
    await expect(preview.getByRole('heading')).toBeFocused();
    await expect(preview.getByText(authorName, { exact: true })).toHaveCount(2);
    await expect(preview.getByText('Auteur 1', { exact: true })).toBeVisible();
    await expect(preview.getByText('Auteur 2', { exact: true })).toBeVisible();

    await publish.check();
    await expect(confirm).toHaveCount(0);
    const named = await prepare();
    expect(named.input.publishNames).toBe(true);
    expect(named.input.requestId).not.toBe(first.input.requestId);
    const namedTitles = named.data.preview.groups.map(group => group.frame.text);
    expect(new Set(namedTitles).size).toBe(2);
    expect(namedTitles.every(title => title.startsWith(authorName))).toBe(true);
    await publish.uncheck();
    await expect(confirm).toHaveCount(0);
    const neutral = await prepare();
    expect(neutral.input.publishNames).toBe(false);
    expect(neutral.input.requestId).not.toBe(named.input.requestId);
    expect(await scene()).toEqual(original);
    expect(events).toEqual([]);

    const committed = await submit('', 201, () => confirm.click());
    expect(committed.input).toEqual({ ...neutral.input, previewToken: neutral.data.preview.token });
    await expect(dialog).toHaveCount(0);
    const receipt = committed.data.receipt;
    expect(receipt).toMatchObject({ firstRevision: original.revision + 1, lastRevision: original.revision + 4 });
    await expect.poll(() => events.length).toBe(1);
    expect(events[0].type).toBe('ops');
    expect(events[0].operations.map(({ revision, op }) => [revision, op.kind])).toEqual([
      [original.revision + 1, 'create'], [original.revision + 2, 'create'],
      [original.revision + 3, 'update'], [original.revision + 4, 'update'],
    ]);
    const arranged = await scene();
    expect(arranged.objects.filter(object => object.type === 'frame').map(frame => frame.text)).toEqual(['Auteur 1', 'Auteur 2']);
    expect(new Set(arranged.objects.filter(object => object.type === 'sticky').map(note => note.frameParentId))).toEqual(new Set(receipt.frameIds));
    expect(JSON.stringify(arranged.objects)).not.toContain(authorName);

    const undone = await submit('/history', 200, () => button(owner, 'Annuler (Ctrl+Z)').click());
    expect(undone.input).toMatchObject({ direction: 'undo', previousRequestId: receipt.requestId });
    const detached = await scene();
    expect(detached.objects.every(object => object.frameParentId == null)).toBe(true);
    expect(detached.objects.map(({ frameParentId, ...object }) => object)).toEqual(original.objects);
    const redone = await submit('/history', 200, () => button(owner, 'Rétablir (Ctrl+Maj+Z)').click());
    expect(redone.input).toMatchObject({ direction: 'redo', previousRequestId: undone.data.receipt.requestId });
    await expect.poll(() => events.length).toBe(3);
    expect(events.every(event => event.type === 'ops' && event.operations.length === 4)).toBe(true);
    const restored = await scene();
    expect(restored.revision).toBe(redone.data.receipt.lastRevision);
    expect(restored.objects.filter(object => object.type === 'frame').map(frame => frame.text)).toEqual(['Auteur 1', 'Auteur 2']);
    await viewer.reload();
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(viewer);
    const outline = viewer.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list');
    await expect(outline.getByText('Auteur 1', { exact: true })).toBeVisible();
    await expect(outline.getByText('Auteur 2', { exact: true })).toBeVisible();
    expect(await scene()).toEqual(restored);
  } finally {
    await Promise.all([peerContext.close(), viewerContext.close()]);
  }
});
