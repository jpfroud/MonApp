import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const copyLabel = 'Copier pour synchroniser';
const insertionTitle = 'Insérer une copie liée';
const navigationTitle = 'Copies liées';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const boardPath = board => `/api/boards/${board.id}`;
const copiesPath = board => `${boardPath(board)}/synced-copies`;
const objectPath = (board, objectId) => `/?board=${board.id}#object=${objectId}`;
const address = (board, objectId) => ({ boardId: board.id, boardName: board.name, objectId });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openBoard(page, route) {
  await page.goto(route);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function arriveAt(page, board, objectId) {
  await expect(page).toHaveURL(url => url.searchParams.get('board') === board.id
    && new URLSearchParams(url.hash.slice(1)).get('object') === objectId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function pasteText(page, text) {
  const handled = await page.getByTestId('board-canvas').evaluate((canvas, value) => {
    // The virtual clipboard exercises the same paste handler across Chromium, Firefox and WebKit.
    const data = new DataTransfer();
    data.setData('text/plain', value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  }, text);
  expect(handled).toBe(true);
}

async function navigation(page, board, objectId, section) {
  const properties = await showObjectProperties(page, section);
  const path = `${copiesPath(board)}/${objectId}`;
  const [response] = await Promise.all([
    page.waitForResponse(reply => new URL(reply.url()).pathname === path && reply.request().method() === 'GET'),
    button(properties, 'Voir les copies liées').click(),
  ]);
  const dialog = page.getByRole('dialog', { name: navigationTitle, exact: true });
  await expect(dialog).toBeVisible();
  return { response, dialog };
}

test('an explicit clipboard reference asks before linking and navigates only to readable placements', async ({ page, browser, baseURL }) => {
  test.setTimeout(80_000);
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Synchronisation'), registerByApi(reader, 'Camille Navigation')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    const { user: participant } = await json(await reader.request.get('/api/auth/me'));
    const original = { id: randomUUID(), type: 'sticky', x: -90, y: -55, w: 200, h: 110, text: 'Titre de recette à ne pas copier' };
    const { board: source } = await json(await page.request.post('/api/boards/import', { data: {
      name: 'Original de synchronisation', objects: [original],
    } }), 201);
    async function createBoard(name) {
      return (await json(await page.request.post('/api/boards', { data: { name } }), 201)).board;
    }
    const target = await createBoard('Destination de synchronisation');
    const privateBoard = await createBoard('Destination privée de navigation');
    await grantByApi(page, source.id, email, 'viewer');
    await grantByApi(page, target.id, email, 'viewer');

    await page.addInitScript(() => {
      window.syncedClipboardWrites = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        async writeText(text) { window.syncedClipboardWrites.push(text); },
      } });
    });
    await page.bringToFront();
    await openBoard(page, objectPath(source, original.id));
    const sourceProperties = await showObjectProperties(page, 'Étiquettes, liens et actions');
    await button(sourceProperties, copyLabel).click();
    await expect(page.getByText('Référence de copie liée copiée.', { exact: true })).toBeVisible();
    const sourceUrl = new URL(objectPath(source, original.id), baseURL).href;
    const marker = `canevif-linked-copy/v1\n${sourceUrl}`;
    expect(await page.evaluate(() => window.syncedClipboardWrites)).toEqual([marker]);

    await openBoard(page, `/?board=${target.id}`);
    const initial = await json(await page.request.get(boardPath(target)));
    let linkedPosts = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === copiesPath(target) && request.method() === 'POST') linkedPosts++;
    });
    const confirmation = page.getByRole('dialog', { name: insertionTitle, exact: true });
    async function pasteReference() {
      await pasteText(page, marker);
      await expect(confirmation.getByText(/^Confirmez l’insertion de la copie liée dans ce tableau\./u)).toBeVisible();
      await expect(confirmation.getByRole('textbox', { name: 'Lien vers l’objet', exact: true })).toHaveValue(sourceUrl);
    }
    await pasteReference();
    const beforeCancel = await json(await page.request.get(boardPath(target)));
    expect(beforeCancel.revision).toBe(initial.revision);
    expect(beforeCancel.objects).toEqual(initial.objects);
    expect(linkedPosts).toBe(0);
    await button(confirmation, 'Annuler').click();
    await expect(confirmation).toHaveCount(0);

    await pasteText(page, sourceUrl);
    await expect(confirmation).toHaveCount(0);
    await expect.poll(async () => (await json(await page.request.get(boardPath(target)))).objects).toEqual([
      // Un lien vers un tableau se colle en carte (lot 23) : elle ne nomme pas le tableau.
      expect.objectContaining({ type: 'rect', text: `Tableau Canevif\n${new URL(sourceUrl).host}`, linkUrl: sourceUrl }),
    ]);
    expect(linkedPosts).toBe(0);

    await pasteReference();
    const [inserted] = await Promise.all([
      page.waitForResponse(reply => new URL(reply.url()).pathname === copiesPath(target) && reply.request().method() === 'POST'),
      button(confirmation, 'Insérer la copie').click(),
    ]);
    const { copyId, revision } = await json(inserted, 201);
    await expect(confirmation).toHaveCount(0);
    expect(linkedPosts).toBe(1);
    const after = await json(await page.request.get(boardPath(target)));
    expect(after.revision).toBe(revision);
    expect(after.objects).toHaveLength(2);
    expect(after.objects.find(object => object.id === copyId)).toMatchObject({ type: 'rect', text: 'Copie liée' });

    const { draftScope } = await json(await page.request.get(boardPath(privateBoard)));
    await json(await page.request.post(copiesPath(privateBoard), {
      headers: { 'X-Canevif-Account': owner.id },
      data: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: 0, y: 0 },
    }), 201);
    const expectedNavigation = {
      navigation: { original: address(source, original.id), copies: [address(target, copyId)], nextCursor: null },
    };
    await reader.bringToFront();
    await expect.poll(() => reader.evaluate(() => document.visibilityState)).toBe('visible');
    await openBoard(reader, objectPath(target, copyId));
    const fromTarget = await navigation(reader, target, copyId);
    expect(await fromTarget.response.request().headerValue('x-canevif-account')).toBe(participant.id);
    expect(await json(fromTarget.response)).toEqual(expectedNavigation);
    await expect(fromTarget.dialog.getByRole('region', { name: 'Copies', exact: true })
      .getByText(`${target.name} · Objet sélectionné`, { exact: true })).toBeVisible();
    await expect(fromTarget.dialog).not.toContainText(privateBoard.name);
    await button(fromTarget.dialog.getByRole('region', { name: 'Original', exact: true }), source.name).click();
    await arriveAt(reader, source, original.id);

    const fromSource = await navigation(reader, source, original.id, 'Étiquettes, liens et actions');
    expect(await json(fromSource.response)).toEqual(expectedNavigation);
    await expect(fromSource.dialog.getByRole('region', { name: 'Original', exact: true })
      .getByText(`${source.name} · Objet sélectionné`, { exact: true })).toBeVisible();
    await expect(fromSource.dialog).not.toContainText(privateBoard.name);
    await button(fromSource.dialog.getByRole('region', { name: 'Copies', exact: true }), target.name).click();
    await arriveAt(reader, target, copyId);

    await json(await page.request.delete(`${boardPath(source)}/share?email=${encodeURIComponent(email)}`));
    const denied = await navigation(reader, target, copyId);
    expect(denied.response.status()).toBe(404);
    expect(await denied.response.request().headerValue('x-canevif-account')).toBe(participant.id);
    await expect(denied.dialog.getByRole('alert')).toHaveText('Les emplacements de cette copie ne sont plus accessibles.');
    await expect(denied.dialog).not.toContainText(source.name);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    // The reader UI cancels denial bodies. Verify the JSON separately with its same session and account pin.
    const deniedApi = await reader.request.get(denied.response.url(), { headers: { 'X-Canevif-Account': participant.id } });
    expect(await json(deniedApi, 404)).toMatchObject({ code: 'synced_copy_source_unavailable' });
  } finally {
    await readerContext.close();
  }
});
