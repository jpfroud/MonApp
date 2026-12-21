import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showBoardOptionsGroup } from './support.mjs';

const title = 'Jetons de création de notes';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const outline = page => page.getByRole('complementary', { name: 'Plan du tableau', exact: true });

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('a script publishes one live note after the owner delegates creation and stops after revocation', async ({ page, browser, baseURL }) => {
  test.skip(process.env.MONAPP_BOARD_NOTE_API !== '1', 'Note creation API requires its optional runtime flag.');
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Mina Automatisation'), registerByApi(reader, 'Noa Lecteur')]);
    const created = await page.request.post('/api/boards', { data: { name: 'Notes scriptées' } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await Promise.all([page.goto('/?board=' + board.id), reader.goto('/?board=' + board.id)]);
    for (const actor of [page, reader]) await expect(actor.locator('#connection-status')).toContainText('En direct');
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Accès et collaboration');
    await expect(button(reader, title)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await reader.keyboard.press('Escape');
    await button(reader, 'Rechercher').click();

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Accès et collaboration');
    await button(page, title).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const label = 'Collecteur de recette';
    await dialog.getByRole('textbox', { name: 'Nom du jeton', exact: true }).fill(label);
    await button(dialog, 'Créer le jeton').click();
    const output = dialog.getByRole('textbox', { name: 'Jeton de création de notes', exact: true });
    await expect(output).toBeFocused();
    const token = await output.inputValue();
    expect(/^monapp_note_[A-Za-z0-9_-]{43}$/u.test(token)).toBe(true);
    const text = 'Retour de terrain synthétique';
    const noteName = text + ' Note';
    const endpoint = new URL('/api/v1/boards/' + board.id + '/sticky-notes', baseURL);
    const submit = key => fetch(endpoint, { method: 'POST', credentials: 'omit', signal: AbortSignal.timeout(8_000),
      headers: { Authorization: 'Bearer ' + token, 'Idempotency-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, x: -45, y: 120 }) });
    const key = randomUUID();
    const first = await submit(key);
    expect(first.status).toBe(201);
    const receipt = await first.json();
    const replay = await submit(key);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(receipt);
    await expect(outline(reader).getByRole('button', { name: noteName, exact: true })).toHaveCount(1);

    await button(dialog, 'Fermer').click();
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Accès et collaboration');
    await button(page, title).click();
    await expect(output).toHaveCount(0);
    await button(dialog, 'Révoquer ' + label).click();
    await button(dialog, 'Confirmer la révocation').click();
    await expect(dialog.getByText('Jeton révoqué.', { exact: true })).toBeVisible();
    const denied = await submit(randomUUID());
    expect(denied.status).toBe(401);
    expect((await denied.json()).code).toBe('note_grant_invalid');
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    if (!await outline(reader).isVisible()) await button(reader, 'Rechercher').click();
    await expect(outline(reader).getByRole('button', { name: noteName, exact: true })).toHaveCount(1);
  } finally { await readerContext.close(); }
});

test('explicit note management edits and removes the script note live while preserving the original creation scope', async ({ page, browser, baseURL }) => {
  test.skip(process.env.MONAPP_BOARD_NOTE_API !== '1', 'Note creation API requires its optional runtime flag.');
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Mina Gestion API'), registerByApi(reader, 'Noa Lecteur API')]);
    const created = await page.request.post('/api/boards', { data: { name: 'Gestion des notes scriptées' } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await Promise.all([page.goto('/?board=' + board.id), reader.goto('/?board=' + board.id)]);
    for (const actor of [page, reader]) await expect(actor.locator('#connection-status')).toContainText('En direct');
    await button(reader, 'Rechercher').click();
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Accès et collaboration');
    await button(page, title).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const permission = dialog.getByRole('combobox', { name: 'Autorisation', exact: true });
    await expect(permission).toHaveValue('create');
    await permission.selectOption('manage-created');
    await dialog.getByRole('textbox', { name: 'Nom du jeton', exact: true }).fill('Gestion temporaire');
    await button(dialog, 'Créer le jeton').click();
    const output = dialog.getByRole('textbox', { name: 'Jeton de création de notes', exact: true });
    await expect(output).toBeFocused();
    const token = await output.inputValue();
    const endpoint = new URL('/api/v1/boards/' + board.id + '/sticky-notes', baseURL);
    const send = (resource, method, data, options = {}) => fetch(resource, {
      method, credentials: 'omit', signal: AbortSignal.timeout(8_000),
      headers: { Authorization: 'Bearer ' + token, ...(data !== undefined && { 'Content-Type': 'application/json' }), ...options },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
    const original = 'Note temporaire du script';
    const item = await send(endpoint, 'POST', { text: original, x: -40, y: 120 }, { 'Idempotency-Key': randomUUID() });
    expect(item.status).toBe(201);
    const { objectId } = await item.json();
    const resource = new URL(endpoint.pathname + '/' + objectId, endpoint);
    await expect(outline(reader).getByRole('button', { name: original + ' Note', exact: true })).toBeVisible();

    const current = await send(resource, 'GET');
    expect(current.status).toBe(200);
    const etag = current.headers.get('etag');
    expect(etag).toBeTruthy();
    const updated = 'Note actualisée du script';
    const patch = await send(resource, 'PATCH', { text: updated }, { 'Idempotency-Key': randomUUID(), 'If-Match': etag });
    expect(patch.status).toBe(200);
    await expect(outline(reader).getByRole('button', { name: updated + ' Note', exact: true })).toBeVisible();
    const nextTag = patch.headers.get('etag');
    expect(nextTag).toBeTruthy();

    const removed = await send(resource, 'DELETE', undefined, { 'Idempotency-Key': randomUUID(), 'If-Match': nextTag });
    expect(removed.status).toBe(200);
    await expect(outline(reader).getByRole('button', { name: updated + ' Note', exact: true })).toHaveCount(0);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    if (!await outline(reader).isVisible()) await button(reader, 'Rechercher').click();
    await expect(outline(reader).getByText('Les objets apparaîtront ici.', { exact: true })).toBeVisible();
  } finally { await readerContext.close(); }
});
