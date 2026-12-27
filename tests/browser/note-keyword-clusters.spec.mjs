import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, openBoardSearch, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

test('groups notes sharing a keyword and restores their original identities and positions', async ({ page: owner, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Lou Édition'), registerByApi(reader, 'Noa Lecture')]);
    const notes = ['Préparer le CLIENT', 'Retour client', 'Livraison mardi', 'Budget trimestriel'].map((text, index) => ({
      id: randomUUID(), type: 'sticky', text, x: -190 + 160 * index, y: index % 2 ? 90 : -80, w: 145, h: 105,
      ...(index === 0 && { tags: ['Suivi commercial'], fill: '#bde9e1' }),
    }));
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Regroupement par mots-clés', objects: notes } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const open = `/?board=${board.id}`;
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();

    async function scene() {
      const response = await reader.request.get(path);
      expect(response.ok()).toBe(true);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }

    async function submit(suffix, status, action) {
      const received = owner.waitForResponse(response => new URL(response.url()).pathname === `${path}/note-keyword-clusters${suffix}`
        && response.request().method() === 'POST');
      await action();
      const response = await received;
      expect(response.status()).toBe(status);
      expect(response.request().headers()['x-canevif-account']).toBe(user.id);
      return { input: response.request().postDataJSON(), body: await response.json() };
    }

    const events = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${path}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(payload.toString());
        if (event.type === 'ops' || event.type === 'op') events.push(event);
      });
    });

    async function checkBatch(index, revision, kinds) {
      await expect.poll(() => events.length).toBe(index + 1);
      expect(events[index].type).toBe('ops');
      expect(events[index].operations.map(({ op, revision }) => [op.kind, revision]))
        .toEqual(kinds.map((kind, offset) => [kind, revision + offset + 1]));
    }

    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner.goto(open), reader.goto(open)]);
    for (const page of [owner, reader]) await expect(page.locator('#connection-status')).toContainText('En direct');
    const outline = reader.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list');
    await openBoardSearch(reader);
    await expect(outline.getByText(notes[0].text, { exact: true })).toBeVisible();
    const original = await scene();

    await owner.getByTestId('board-canvas').press('Control+a');
    await button(await showSelectionProperties(owner), 'Regrouper dans une zone').click();
    const dialog = owner.getByRole('dialog', { name: 'Regrouper des post-it', exact: true });
    const mode = dialog.getByRole('combobox', { name: 'Répartition des post-it', exact: true });
    await expect(mode).toHaveValue('manual');
    await expect(dialog.getByRole('textbox', { name: 'Titre de la zone', exact: true })).toHaveValue('Post-it regroupés');
    await mode.selectOption({ label: 'Par mots-clés' });
    const confirm = button(dialog, 'Créer les zones');
    await expect(confirm).toHaveCount(0);

    const prepared = await submit('/preview', 200, () => button(dialog, 'Prévisualiser le regroupement').click());
    expect(Object.keys(prepared.input).sort()).toEqual(['draftScope', 'noteIds', 'requestId']);
    expect(new Set(prepared.input.noteIds)).toEqual(new Set(notes.map(note => note.id)));
    const { groups, notes: placements, copies, token } = prepared.body.preview;
    expect(groups).toHaveLength(2);
    expect(copies).toEqual([]);
    const keywordGroup = groups.find(group => group.keyword === 'client');
    const unmatchedGroup = groups.find(group => group.keyword === null);
    expect(keywordGroup).toMatchObject({ noteCount: 2 });
    expect(unmatchedGroup).toMatchObject({ noteCount: 2 });
    expect(new Set(placements.filter(note => note.parentId === keywordGroup.frame.id).map(note => note.id)))
      .toEqual(new Set(notes.slice(0, 2).map(note => note.id)));
    expect(new Set(placements.filter(note => note.parentId === unmatchedGroup.frame.id).map(note => note.id)))
      .toEqual(new Set(notes.slice(2).map(note => note.id)));
    const preview = dialog.getByRole('region', { name: 'Aperçu des zones par mots-clés', exact: true });
    await expect(preview.getByRole('heading')).toBeFocused();
    await expect(preview.getByText(keywordGroup.frame.text, { exact: true })).toBeVisible();
    await expect(preview.getByText('Aucun mot-clé commun', { exact: true })).toBeVisible();
    await expect(preview.getByText('2 post-it', { exact: true })).toHaveCount(2);
    expect(await scene()).toEqual(original);
    expect(events).toEqual([]);

    const committed = await submit('', 201, () => confirm.click());
    expect(committed.input).toEqual({ ...prepared.input, previewToken: token });
    const { receipt } = committed.body;
    expect(receipt).toMatchObject({ frameIds: groups.map(group => group.frame.id), firstRevision: original.revision + 1, lastRevision: original.revision + 6 });
    await expect(dialog).toHaveCount(0);
    await checkBatch(0, original.revision, ['create', 'create', 'update', 'update', 'update', 'update']);
    const grouped = await scene();
    expect(grouped.revision).toBe(receipt.lastRevision);
    expect(grouped.objects).toHaveLength(6);
    for (const { frame } of groups) await expect(outline.getByText(frame.text, { exact: true })).toBeVisible();
    for (const { id, x, y, parentId, before } of placements) {
      const previous = original.objects.find(note => note.id === id);
      expect(before).toEqual({ x: previous.x, y: previous.y, parentId: null });
      expect(grouped.objects.find(note => note.id === id)).toEqual({ ...previous, x, y, frameParentId: parentId });
    }

    const undone = await submit('/history', 200, () => button(owner, 'Annuler (Ctrl+Z)').click());
    expect(undone.input).toMatchObject({ direction: 'undo', previousRequestId: receipt.requestId });
    await checkBatch(1, grouped.revision, ['update', 'update', 'update', 'update', 'delete', 'delete']);
    const detached = await scene();
    expect(detached.revision).toBe(undone.body.receipt.lastRevision);
    expect(detached.objects.every(object => object.type === 'sticky' && object.frameParentId == null)).toBe(true);
    expect(detached.objects.map(({ frameParentId, ...object }) => object)).toEqual(original.objects);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(reader);
    await expect(outline.getByText(notes[0].text, { exact: true })).toBeVisible();
    await expect(outline.getByText('Aucun mot-clé commun', { exact: true })).toHaveCount(0);
    expect(await scene()).toEqual(detached);
  } finally {
    await readerContext.close();
  }
});
