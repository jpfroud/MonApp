import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const title = 'Jetons de lecture API';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const grantDialog = page => page.getByRole('dialog', { name: title, exact: true });

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function openBoard(page, id) {
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function openGrants(page) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Accès et collaboration');
  await button(page, title).click();
  const dialog = grantDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

function waitForApi(page, path, method) {
  return page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === method);
}

test('the owner can issue a one-hour bearer for a script and revoke it without exposing it again', async ({ page, browser, baseURL }) => {
  test.setTimeout(80_000);
  const origin = new URL(baseURL);
  expect(['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)).toBe(true);
  const readScript = (path, token) => fetch(new URL(path, origin), {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Mina Accès de recette'), registerByApi(reader, 'Noa Lecture de recette')]);
    const account = await page.request.get('/api/auth/me');
    expect(account.status()).toBe(200);
    const { user } = await account.json();
    const note = { id: randomUUID(), type: 'sticky', x: -42, y: 60, w: 180, h: 120, text: 'Relire la note synthétique du tableau' };
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Tableau pour la lecture déléguée', objects: [{ ...note, linkUrl: 'https://example.test/lien-privé' }],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const grantsPath = '/api/boards/' + board.id + '/read-grants';
    const itemsPath = '/api/v1/boards/' + board.id + '/items';
    await grantByApi(page, board.id, readerEmail, 'viewer');

    await Promise.all([openBoard(page, board.id), openBoard(reader, board.id)]);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Accès et collaboration');
    await expect(button(reader, title)).toHaveCount(0);
    const forbidden = await reader.request.get(grantsPath, {
      headers: { 'X-Canevif-Account': (await (await reader.request.get('/api/auth/me')).json()).user.id },
    });
    expect(forbidden.status()).toBe(403);
    const withoutBearer = await page.request.get(itemsPath);
    expect(withoutBearer.status()).toBe(401);

    const dialog = await openGrants(page);
    await expect(dialog.getByText('Aucun jeton actif.', { exact: true })).toBeVisible();
    const grantLabel = 'Lecture de recette horaire';
    await dialog.getByRole('textbox', { name: 'Nom du jeton', exact: true }).fill(grantLabel);
    await dialog.getByRole('combobox', { name: 'Durée de validité', exact: true }).selectOption('1h');
    const [created] = await Promise.all([
      waitForApi(page, grantsPath, 'POST'),
      button(dialog, 'Créer le jeton').click(),
    ]);
    expect(created.status()).toBe(201);
    expect(created.request().postDataJSON()).toEqual({ label: grantLabel, lifetime: '1h' });
    expect((await created.request().allHeaders())['x-canevif-account']).toBe(user.id);
    const output = dialog.getByRole('textbox', { name: 'Jeton de lecture', exact: true });
    await expect(output).toBeVisible();
    await expect(output).toBeFocused();
    const secret = await output.inputValue();
    expect(/^canevif_read_[A-Za-z0-9_-]{43}$/u.test(secret)).toBe(true);
    const { grant, token: issued } = await created.json();
    expect(secret === issued).toBe(true);
    expect(grant.label).toBe(grantLabel);
    expect(Date.parse(grant.expiresAt) - Date.parse(grant.createdAt)).toBe(60 * 60_000);

    const list = await readScript(itemsPath, secret);
    expect(list.status).toBe(200);
    expect(list.headers.get('cache-control')).toBe('no-store');
    expect(list.headers.has('set-cookie')).toBe(false);
    const receipt = await list.text();
    expect(receipt.includes(secret) || receipt.includes(grantLabel)).toBe(false);
    expect(JSON.parse(receipt)).toEqual({ revision: 0, items: [note], nextCursor: null });
    const single = await readScript(itemsPath + '/' + note.id, secret);
    expect(single.status).toBe(200);
    expect(await single.json()).toEqual({ revision: 0, item: note });

    await button(dialog, 'Fermer').click();
    await expect(dialog).toHaveCount(0);
    const [opened] = await Promise.all([waitForApi(page, grantsPath, 'GET'), openGrants(page)]);
    expect(opened.status()).toBe(200);
    const metadata = await opened.text();
    expect(metadata.includes(secret)).toBe(false);
    expect(JSON.parse(metadata)).toEqual({ grants: [grant] });
    await expect(dialog.getByRole('list', { name: 'Jetons actifs', exact: true }).getByText(grantLabel, { exact: true })).toBeVisible();
    await expect(output).toHaveCount(0);

    await button(dialog, 'Révoquer ' + grantLabel).click();
    const confirm = dialog.getByRole('region', { name: 'Révoquer « ' + grantLabel + ' »', exact: true });
    await expect(button(confirm, 'Annuler la révocation')).toBeFocused();
    const beforeConfirm = await readScript(itemsPath, secret);
    expect(beforeConfirm.status).toBe(200);
    await beforeConfirm.arrayBuffer();
    const [revoked] = await Promise.all([
      waitForApi(page, grantsPath + '/' + grant.id, 'DELETE'),
      button(confirm, 'Confirmer la révocation').click(),
    ]);
    expect(revoked.status()).toBe(200);
    expect(await revoked.json()).toEqual({ revoked: true });
    await expect(dialog.getByText('Jeton révoqué.', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Aucun jeton actif.', { exact: true })).toBeVisible();
    const denied = await readScript(itemsPath, secret);
    expect(denied.status).toBe(401);
    expect(denied.headers.get('www-authenticate')).toBe('Bearer realm="Canevif"');
    const denial = await denied.text();
    expect(denial.includes(secret) || denial.includes(grantLabel) || denial.includes(note.text)).toBe(false);
    expect(JSON.parse(denial)).toMatchObject({ code: 'read_grant_invalid' });
  } finally {
    await readerContext.close();
  }
});
