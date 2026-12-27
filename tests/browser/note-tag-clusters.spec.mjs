import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, openBoardSearch, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const byId = objects => new Map(objects.map(object => [object.id, object]));

async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

test('groups a multi-tag note with one copy and restores both original notes through history', async ({ page: owner, browser, baseURL }) => {
  test.setTimeout(95_000);
  const viewerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const viewer = await viewerContext.newPage();
    const [, viewerEmail] = await Promise.all([registerByApi(owner, 'Jules Édition'), registerByApi(viewer, 'Eden Lecture')]);
    const tagged = { id: randomUUID(), type: 'sticky', x: -180, y: -85, w: 155, h: 120,
      text: 'Préparer les exemples', fill: '#bde9e1', tags: ['Zèbre', 'Atelier'] };
    const untagged = { id: randomUUID(), type: 'sticky', x: 80, y: 145, w: 145, h: 105, text: 'Faire le bilan' };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Regrouper par étiquette', objects: [tagged, untagged] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const open = `/?board=${board.id}`;
    await grantByApi(owner, board.id, viewerEmail, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const events = [];
    viewer.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${path}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(payload.toString());
        if (event.type === 'ops' || event.type === 'op') events.push(event);
      });
    });

    async function scene() {
      const response = await viewer.request.get(path);
      expect(response.ok()).toBe(true);
      const { revision, objects } = await response.json();
      return { revision, objects };
    }

    async function submit(suffix, status, action) {
      const observed = owner.waitForResponse(response => new URL(response.url()).pathname === `${path}/note-tag-clusters${suffix}`
        && response.request().method() === 'POST');
      await action();
      const response = await observed;
      expect(response.status()).toBe(status);
      expect(response.request().headers()['x-canevif-account']).toBe(user.id);
      return { input: response.request().postDataJSON(), data: await response.json() };
    }

    async function singleBatch(index, receipt, counts) {
      await expect.poll(() => events.length).toBe(index + 1);
      const event = events[index];
      expect(event.type).toBe('ops');
      expect(event.operations).toHaveLength(6);
      expect(event.operations.map(({ revision }) => revision)).toEqual(Array.from({ length: 6 }, (_, offset) => receipt.firstRevision + offset));
      expect(receipt.lastRevision).toBe(receipt.firstRevision + 5);
      for (const [kind, count] of Object.entries(counts)) {
        expect(event.operations.filter(({ op }) => op.kind === kind)).toHaveLength(count);
      }
    }

    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner.goto(open), viewer.goto(open)]);
    for (const page of [owner, viewer]) await expect(page.locator('#connection-status')).toContainText('En direct');
    const viewerOutline = viewer.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list');
    await openBoardSearch(viewer);
    await expect(viewerOutline.getByText(tagged.text, { exact: true })).toBeVisible();
    const original = await scene();

    await owner.getByTestId('board-canvas').press('Control+a');
    await button(await showSelectionProperties(owner), 'Regrouper dans une zone').click();
    const dialog = owner.getByRole('dialog', { name: 'Regrouper des post-it', exact: true });
    await dialog.getByRole('combobox', { name: 'Répartition des post-it', exact: true }).selectOption({ label: 'Par étiquette' });
    const confirm = button(dialog, 'Créer les zones et les copies');
    await expect(confirm).toHaveCount(0);
    const prepared = await submit('/preview', 200, () => button(dialog, 'Prévisualiser le regroupement').click());
    expect(Object.keys(prepared.input).sort()).toEqual(['draftScope', 'noteIds', 'requestId']);
    expect(new Set(prepared.input.noteIds)).toEqual(new Set([tagged.id, untagged.id]));
    const { groups, notes: placements, copies, token } = prepared.data.preview;
    expect(groups.map(({ tag, frame, originalCount, copyCount }) => [tag, frame.text, originalCount, copyCount])).toEqual([
      ['atelier', 'Atelier', 1, 0], ['zèbre', 'Zèbre', 0, 1], [null, 'Sans étiquette', 1, 0],
    ]);
    expect(copies).toHaveLength(1);
    const [copy] = copies;
    expect(copy).toMatchObject({ sourceId: tagged.id, parentId: groups[1].frame.id });
    const preview = dialog.getByRole('region', { name: 'Aperçu des zones par étiquette', exact: true });
    await expect(preview.getByRole('heading')).toBeFocused();
    await expect(preview.getByRole('listitem')).toHaveCount(3);
    await expect(preview.getByText('Sans étiquette', { exact: true })).toBeVisible();
    await expect(preview.getByRole('listitem').filter({ hasText: 'Zèbre' })).toContainText('1 copie');
    await expect(preview.locator('dl')).toHaveText(/Post-it d’origine déplacés\s*2\s*Copies à créer\s*1/u);
    expect(await scene()).toEqual(original);
    expect(events).toEqual([]);

    const committed = await submit('', 201, () => confirm.click());
    expect(committed.input).toEqual({ ...prepared.input, previewToken: token });
    const receipt = committed.data.receipt;
    expect(receipt).toMatchObject({ firstRevision: original.revision + 1, frameIds: groups.map(({ frame }) => frame.id), copyIds: [copy.id] });
    await expect(dialog).toHaveCount(0);
    await singleBatch(0, receipt, { create: 4, update: 2 });
    const arranged = await scene();
    expect(arranged.revision).toBe(receipt.lastRevision);
    expect(arranged.objects).toHaveLength(6);
    const arrangedObjects = byId(arranged.objects);
    const beforeObjects = byId(original.objects);
    for (const { frame } of groups) {
      expect(arrangedObjects.get(frame.id)).toEqual(frame);
      await expect(viewerOutline.getByText(frame.text, { exact: true })).toBeVisible();
    }
    expect(placements.find(note => note.id === tagged.id).parentId).toBe(groups[0].frame.id);
    expect(placements.find(note => note.id === untagged.id).parentId).toBe(groups[2].frame.id);
    for (const { id, x, y, parentId } of placements) {
      expect(arrangedObjects.get(id)).toEqual({ ...beforeObjects.get(id), x, y, frameParentId: parentId });
    }
    expect(arrangedObjects.get(copy.id)).toMatchObject({ id: copy.id, type: 'sticky', x: copy.x, y: copy.y,
      w: tagged.w, h: tagged.h, text: tagged.text, fill: tagged.fill, frameParentId: copy.parentId });

    const undone = await submit('/history', 200, () => button(owner, 'Annuler (Ctrl+Z)').click());
    expect(undone.input).toMatchObject({ direction: 'undo', previousRequestId: receipt.requestId });
    expect(undone.data.receipt.firstRevision).toBe(arranged.revision + 1);
    await singleBatch(1, undone.data.receipt, { update: 2, delete: 4 });
    const detached = await scene();
    expect(detached.revision).toBe(undone.data.receipt.lastRevision);
    expect(detached.objects.every(object => object.frameParentId == null)).toBe(true);
    expect(detached.objects.map(({ frameParentId, ...object }) => object)).toEqual(original.objects);

    const redone = await submit('/history', 200, () => button(owner, 'Rétablir (Ctrl+Maj+Z)').click());
    expect(redone.input).toMatchObject({ direction: 'redo', previousRequestId: undone.data.receipt.requestId });
    const next = redone.data.receipt;
    expect(next.firstRevision).toBe(detached.revision + 1);
    expect(next.frameIds).toHaveLength(3);
    expect(next.copyIds).toHaveLength(1);
    const priorIds = [...receipt.frameIds, ...receipt.copyIds];
    const nextIds = [...next.frameIds, ...next.copyIds];
    expect(nextIds.every(id => !priorIds.includes(id))).toBe(true);
    await singleBatch(2, next, { create: 4, update: 2 });
    const remapped = new Map(priorIds.map((id, index) => [id, nextIds[index]]));
    const restored = await scene();
    expect(restored.revision).toBe(next.lastRevision);
    expect(byId(restored.objects)).toEqual(byId(arranged.objects.map(object => ({ ...object, id: remapped.get(object.id) ?? object.id,
      ...(object.frameParentId && { frameParentId: remapped.get(object.frameParentId) }) }))));
    await viewer.reload();
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(viewer);
    await expect(viewerOutline.getByText('Sans étiquette', { exact: true })).toBeVisible();
    expect(await scene()).toEqual(restored);
  } finally {
    await viewerContext.close();
  }
});
