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
