import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { grantByApi, registerByApi } from './support.mjs';
import { chooseAccountCommand } from './home-support.mjs';

test('a user closes selected and remaining remote sessions without losing the current session', async ({ page, browser, baseURL }) => {
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const response = await page.request.post('/api/auth/register', { data: { ...credentials, name: 'Sylvie Collet' } });
  expect(response.status()).toBe(201);
  const created = await page.request.post('/api/boards', { data: { name: 'Suivi des sessions' } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  await page.goto('/');

  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [first, second] = await Promise.all(contexts.map(context => context.newPage()));
    for (const view of [first, second]) {
      const signedIn = await view.request.post('/api/auth/login', { data: credentials });
      expect(signedIn.ok()).toBeTruthy();
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }
    const listing = await first.request.get('/api/auth/sessions');
    expect(listing.status()).toBe(200);
    const { sessions } = await listing.json();
    expect(sessions.map(session => session.authMethod)).toEqual(['password', 'password', 'password']);
    const firstId = sessions.find(session => session.current).id.slice(-8).toUpperCase();
    const opener = page.getByRole('button', { name: 'Mon compte', exact: true });
    await chooseAccountCommand(page, 'Gérer mes sessions');
    const dialog = page.getByRole('dialog', { name: 'Sessions du compte' });
    const rows = dialog.getByRole('list', { name: 'Sessions du compte' }).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('Session actuelle');
    await expect(rows.getByText('Mot de passe', { exact: true })).toHaveCount(3);
    const selected = dialog.getByRole('button', { name: `Fermer la session ${firstId}` });
    await selected.click();
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await expect(selected).toBeFocused();
    await expect(first.locator('#connection-status')).toContainText('En direct');
    await selected.click();
    const confirm = dialog.getByRole('button', { name: 'Confirmer la fermeture' });
    await confirm.click();
    await expect(dialog.getByRole('status')).toHaveText('Une session fermée.');
    await expect(rows).toHaveCount(2);
    await expect(first.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
    await expect(second.locator('#connection-status')).toContainText('En direct');

    await dialog.getByRole('button', { name: 'Fermer les autres sessions' }).click();
    await confirm.click();
    await expect(rows).toHaveCount(1);
    await expect(second.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(opener).toBeFocused();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('an older session with no recorded method displays the fallback label', async ({ browser }) => {
  const database = await temporaryDatabase();
  let app;
  let context;
  try {
    app = await startServer(database.path, { secureCookies: false });
    context = await browser.newContext({ baseURL: app.url });
    const page = await context.newPage();
    await registerByApi(page, 'Session historique');

    // Older session writers recorded no authentication method on the metadata row.
    const db = new DatabaseSync(database.path);
    let changed;
    try {
      changed = db.prepare("UPDATE session_metadata SET auth_method = NULL WHERE auth_method = 'password'").run().changes;
    } finally { db.close(); }
    expect(changed).toBe(1);

    const listing = await page.request.get('/api/auth/sessions');
    expect(listing.status()).toBe(200);
    expect((await listing.json()).sessions.map(({ authMethod, current }) => ({ authMethod, current })))
      .toEqual([{ authMethod: 'legacy', current: true }]);

    await page.goto('/');
    await chooseAccountCommand(page, 'Gérer mes sessions');
    const dialog = page.getByRole('dialog', { name: 'Sessions du compte', exact: true });
    const row = dialog.getByRole('listitem').filter({ hasText: 'Session actuelle' });
    await expect(row.getByText('Méthode de connexion non enregistrée', { exact: true })).toBeVisible();
  } finally {
    await context?.close();
    await app?.close();
    await database.close();
  }
});

test('a page cut before it could read why it was closed still says what happened', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Nour Lien');
  const created = await page.request.post('/api/boards', { data: { name: 'Réseau lent' } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const views = await Promise.all(contexts.map(context => context.newPage()));
    // Une liaison coupée net, comme le fait le serveur quand la page ne lit plus : le navigateur dit 1006, sans motif.
    for (const view of views) await view.addInitScript(() => {
      Object.defineProperties(CloseEvent.prototype, { code: { get: () => 1006 }, reason: { get: () => '' } });
    });
    const guests = await Promise.all(views.map(async (view, rank) => {
      await grantByApi(page, board.id, await registerByApi(view, `Invité ${rank}`), 'viewer');
      return (await (await view.request.get('/api/auth/me')).json()).user;
    }));
    const [removed, signedOut] = views;
    for (const view of views) {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }
    expect((await page.request.delete(`/api/boards/${board.id}/share?member=${guests[0].id}`)).ok()).toBeTruthy();
    expect((await signedOut.request.post('/api/auth/logout', { data: {} })).ok()).toBeTruthy();
    await expect(removed.getByRole('alert')).toContainText('Vous n’avez plus accès à ce tableau.');
    await expect(signedOut.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
    await expect(signedOut.getByText('Votre session est terminée. Reconnectez-vous pour continuer.', { exact: true })).toBeVisible();
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
