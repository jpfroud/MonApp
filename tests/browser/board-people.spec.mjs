import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

// Sous WebKit, le service worker de l’application échappe aux routes de l’essai.
test.use({ serviceWorkers: 'block' });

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

test('removing or lowering says what the general access would give back, and closes it on request', async ({ browser, page }) => {
  await registerByApi(page, 'Camille Martin');
  const context = await browser.newContext();
  const guest = await context.newPage();
  const email = await registerByApi(guest, 'Luc Petit');
  const pin = async view => ({ 'X-Canevif-Account': (await (await view.request.get('/api/auth/me')).json()).user.id });
  const send = async (view, method, path, data) => {
    const answer = await view.request[method](path, { data, headers: await pin(view) });
    expect(answer.ok(), path).toBe(true);
    return answer.json();
  };
  const { organization } = await send(page, 'post', '/api/organizations', { name: 'Atelier' });
  const { token } = await send(page, 'post', `/api/organizations/${organization.id}/invites`, {});
  await send(guest, 'post', '/api/organization-invites/redeem', { token });
  const { board } = await send(page, 'post', '/api/boards', { name: 'Feuille de route', organizationId: organization.id });
  await grantByApi(page, board.id, email, 'viewer');
  await page.goto(`/#personnes=${board.id}`);
  const right = page.getByRole('combobox', { name: 'Droit de Luc Petit' });
  await expect(right).toHaveValue('viewer');

  // Ouvert dans un autre onglet : la page le relit avant de confirmer, et le ferme même quand le droit est déjà le bon.
  const general = `/api/boards/${board.id}/general-access`;
  await send(page, 'put', general, { audience: 'members', role: 'editor' });
  await page.getByRole('checkbox', { name: 'Choisir Luc Petit' }).check();
  await page.getByRole('combobox', { name: 'Droit des personnes choisies' }).selectOption('viewer');
  const lowering = page.getByRole('dialog', { name: 'Changer le droit' });
  await lowering.getByRole('checkbox', { name: /retrouveront « Peut modifier »/u }).check();
  await button(lowering, 'Changer le droit').click();
  await expect(page.getByText('L’accès général est repassé à « Restreint ». Aucun droit n’a changé.')).toBeVisible();
  expect((await send(page, 'get', general)).general).toBeNull();

  // Sans réponse sur l’accès général, la page le dit au lieu de promettre un retrait.
  await page.route(`**${general}`, route => route.abort());
  await right.selectOption('remove');
  const unsure = page.getByRole('dialog', { name: 'Retirer l’accès' });
  await expect(unsure.getByRole('checkbox', { name: /n’a pas pu être vérifié/u })).toBeVisible();
  await button(unsure, 'Annuler').click();
  await page.unroute(`**${general}`);

  // Une relecture manquée garde la liste à l’écran.
  await page.route(`**/api/boards/${board.id}/people`, route => route.fulfill({ status: 429, json: { error: 'Patientez.' } }));
  await right.selectOption('commenter');
  await expect(page.getByText(/La liste n’a pas pu être relue/u)).toBeVisible();
  await expect(right).toBeVisible();
  await context.close();
});
