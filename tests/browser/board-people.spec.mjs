import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('the owner finds, filters, changes, exports and removes the people of a board on a full page', async ({ browser, page }) => {
  await registerByApi(page, 'Camille Martin');
  const boardId = await createBoardByApi(page, 'Feuille de route');
  const others = [];
  for (const name of ['Luc Petit', 'Nour Haddad', 'Zoé Lambert']) {
    const context = await browser.newContext();
    const view = await context.newPage();
    const email = await registerByApi(view, name);
    await grantByApi(page, boardId, email, 'editor');
    others.push({ context, view, email });
  }
  await page.goto(`/#personnes=${boardId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Personnes de «\sFeuille de route\s»$/u);
  const table = page.getByRole('table', { name: 'Personnes ayant accès' });
  await expect(table.getByRole('rowheader')).toHaveCount(4);
  await expect(table.getByText(others[0].email)).toBeVisible();

  await table.getByRole('combobox', { name: 'Droit de Luc Petit' }).selectOption('viewer');
  await expect(page.getByText('1 droit modifié.')).toBeVisible();
  await expect(table.getByRole('combobox', { name: 'Droit de Luc Petit' })).toHaveValue('viewer');

  // L’accès général changé dans un autre onglet se relit avant de confirmer, et se ferme même quand le droit est déjà le bon.
  const account = (await (await page.request.get('/api/session')).json()).user.id;
  const general = `/api/boards/${boardId}/general-access`;
  const pinned = { 'X-MonApp-Account': account, origin: new URL(page.url()).origin };
  expect((await page.request.put(general, { data: { audience: 'accounts', role: 'editor' }, headers: pinned })).status()).toBe(200);
  await table.getByRole('checkbox', { name: 'Choisir Luc Petit' }).check();
  await page.getByRole('combobox', { name: 'Droit des personnes choisies' }).selectOption('viewer');
  const lowering = page.getByRole('dialog', { name: 'Baisser le droit' });
  await lowering.getByRole('checkbox', { name: /retrouveront « Peut modifier »/u }).check();
  await button(lowering, 'Baisser le droit').click();
  await expect(page.getByText('Aucun droit n’a changé.')).toBeVisible();
  expect((await (await page.request.get(general, { headers: pinned })).json()).general).toBeNull();

  // Sans réponse sur l’accès général, la page le dit au lieu de promettre un retrait.
  await page.route(`**${general}`, route => route.abort());
  await table.getByRole('combobox', { name: 'Droit de Luc Petit' }).selectOption('remove');
  const unsure = page.getByRole('dialog', { name: 'Retirer l’accès' });
  await expect(unsure.getByRole('checkbox', { name: /n’a pas pu être vérifié/u })).toBeVisible();
  await button(unsure, 'Annuler').click();
  await page.unroute(`**${general}`);

  const search = page.getByRole('searchbox', { name: 'Rechercher une personne' });
  await search.fill('zoe');
  await expect(table.getByRole('rowheader')).toHaveCount(1);
  const downloading = page.waitForEvent('download');
  await button(page, 'Exporter en CSV').click();
  const csv = await readFile(await (await downloading).path(), 'utf8');
  expect(csv).toContain('Zoé Lambert');
  expect(csv).not.toContain('Luc Petit');
  await search.fill('');

  await table.getByRole('checkbox', { name: 'Choisir toutes les personnes affichées' }).check();
  await expect(page.getByText('3 personnes choisies')).toBeVisible();
  await table.getByRole('checkbox', { name: 'Choisir Zoé Lambert' }).uncheck();
  await button(page, 'Retirer l’accès').click();
  const dialog = page.getByRole('dialog', { name: 'Retirer l’accès' });
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await button(dialog, 'Retirer l’accès').click();
  await expect(page.getByText('2 accès retirés.')).toBeVisible();
  await expect(table.getByRole('rowheader')).toHaveCount(2);
  expect((await others[0].view.request.get(`/api/boards/${boardId}`)).status()).toBe(404);

  await others[2].view.goto(`/#personnes=${boardId}`);
  await expect(others[2].view.getByRole('alert')).toBeVisible();
  await expect(others[2].view.getByRole('table')).toHaveCount(0);

  await button(page, 'Ouvrir le tableau').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page).not.toHaveURL(/personnes=/u);
  await Promise.all(others.map(({ context }) => context.close()));
});
