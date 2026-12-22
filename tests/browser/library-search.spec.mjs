import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register, registerByApi, showObjectProperties } from './support.mjs';

test('library content search limits results to readable boards and opens the exact object or comment', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Éva Roche');
    await register(page, 'Camille Hoarau');
    const note = { id: randomUUID(), type: 'sticky', text: 'Sas de l’écluse', x: 4000, y: 3200, w: 200, h: 150 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Plan fluvial', objects: [note] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const hidden = await page.request.post('/api/boards/import', { data: { name: 'Cahier privé de l’écluse', objects: [{ ...note, id: randomUUID() }] } });
    expect(hidden.status()).toBe(201);
    const boardPath = `/api/boards/${board.id}`;
    const shared = await page.request.post(`${boardPath}/share`, { data: { email, role: 'viewer' } });
    expect(shared.ok()).toBeTruthy();
    const posted = await page.request.post(`${boardPath}/comments`, { data: { objectId: note.id, text: 'Réunion de l’écluse mercredi' } });
    expect(posted.status()).toBe(201);
    const { comment } = await posted.json();

    const dialog = reader.getByRole('dialog', { name: 'Rechercher dans les contenus' });
    async function search() {
      await reader.getByRole('button', { name: 'Rechercher dans les contenus', exact: true }).click();
      await dialog.getByRole('searchbox', { name: 'Mots à rechercher' }).fill('ecluse');
      await dialog.getByRole('button', { name: 'Rechercher', exact: true }).click();
    }

    await search();
    const results = dialog.getByRole('list', { name: 'Résultats de recherche' });
    await expect(results.getByRole('listitem')).toHaveCount(2);
    await expect(results).not.toContainText('Cahier privé');
    await results.getByRole('button', { name: /Sas de l’écluse/ }).click();
    await expect(reader.getByRole('heading', { name: 'Plan fluvial' })).toBeVisible();
    expect(new URL(reader.url()).hash).toBe(`#object=${note.id}`);
    const properties = reader.getByRole('complementary', { name: 'Propriétés', exact: true });
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(properties).toHaveCount(0);
    await showObjectProperties(reader);
    await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(note.text);

    await reader.locator('.home-mark').click();
    await search();
    await results.getByRole('button', { name: /Réunion de l’écluse mercredi/ }).click();
    await expect(reader.locator('.comment-linked')).toContainText(comment.text);
    await expect(reader.locator('.comment-linked')).toBeFocused();
    expect(new URL(reader.url()).hash).toBe(`#comment=${comment.id}`);

    await reader.locator('.home-mark').click();
    const revoked = await page.request.delete(`${boardPath}/share?email=${encodeURIComponent(email)}`);
    expect(revoked.ok()).toBeTruthy();
    await search();
    await expect(dialog.getByRole('status')).toHaveText('Aucun résultat dans les tableaux accessibles.');
  } finally { await context.close(); }
});

test('open library and search clear their results if the browser now uses another account', async ({ browser, page, baseURL }) => {
  const otherContext = await browser.newContext({ baseURL });
  try {
    async function seed(accountPage, label) {
      await registerByApi(accountPage, 'Compte de bibliothèque ' + label);
      const organization = await accountPage.request.post('/api/organizations', { data: { name: 'Équipe Atlas ' + label } });
      expect(organization.status()).toBe(201);
      const board = await accountPage.request.post('/api/boards', { data: { name: 'Atlas ' + label } });
      expect(board.status()).toBe(201);
    }
    const other = await otherContext.newPage();
    await Promise.all([seed(page, 'Boréal'), seed(other, 'Austral')]);
    await page.bringToFront();
    await page.goto('/');
    const boards = page.locator('.board-grid');
    const options = page.locator('.workspace-organization-switch select option');
    await expect(boards).toContainText('Atlas Boréal');
    await expect(options).toHaveText(['Choisir une organisation', 'Équipe Atlas Boréal']);

    await page.getByRole('button', { name: 'Rechercher dans les contenus', exact: true }).click();
    const search = page.getByRole('dialog', { name: 'Rechercher dans les contenus' });
    await search.getByRole('searchbox', { name: 'Mots à rechercher' }).fill('Atlas');
    const submit = search.getByRole('button', { name: 'Rechercher', exact: true });
    const results = search.getByRole('list', { name: 'Résultats de recherche' });
    await submit.click();
    await expect(results).toContainText('Atlas Boréal');

    const replacement = (await otherContext.cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(replacement).toBeTruthy();
    await page.context().addCookies([replacement]);
    const refreshed = ['/api/boards', '/api/organizations'].map(path =>
      page.waitForResponse(response => new URL(response.url()).pathname === path));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    for (const response of await Promise.all(refreshed)) expect(response.status()).toBe(403);
    await expect(boards).toHaveCount(0);
    await expect(options).toHaveText(['Choisir une organisation']);
    await expect(search).toHaveCount(0);
    await expect(results).toHaveCount(0);

    await page.getByRole('button', { name: 'Rechercher dans les contenus', exact: true }).click();
    await search.getByRole('searchbox', { name: 'Mots à rechercher' }).fill('Atlas');
    const reading = page.waitForResponse(response => new URL(response.url()).pathname === '/api/search');
    await submit.click();
    expect((await reading).status()).toBe(403);
    await expect(search.getByRole('alert')).toHaveText('Le compte actif a changé. Rouvrez la bibliothèque avec ce compte.');
    await expect(results).toHaveCount(0);

    await page.reload();
    await expect(boards).toContainText('Atlas Austral');
    await expect(boards).not.toContainText('Atlas Boréal');
    await expect(options).toHaveText(['Choisir une organisation', 'Équipe Atlas Austral']);
  } finally { await otherContext.close(); }
});
