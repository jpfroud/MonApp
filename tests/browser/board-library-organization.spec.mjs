import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';
import { showHome } from './home-support.mjs';

async function createBoard(page, name, after) {
  // The application server in this fixture uses the host clock for board dates.
  if (after) await expect.poll(() => Date.now()).toBeGreaterThan(Date.parse(after.updatedAt));
  const response = await page.request.post('/api/boards', { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json()).board;
}

test('library sorts authorized boards and tracks ownership across an editor transfer', async ({ page, browser, baseURL }) => {
  const previousOwnerContext = await browser.newContext({ baseURL });
  try {
    const previousOwner = await previousOwnerContext.newPage();
    await registerByApi(previousOwner, 'Propriétaire de recette');
    const email = await registerByApi(page, 'Membre de recette');
    const account = await page.request.get('/api/auth/me');
    expect(account.status()).toBe(200);
    const { user } = await account.json();

    const first = await createBoard(page, 'Équipe 10');
    const shared = await createBoard(previousOwner, 'Zèbre', first);
    await grantByApi(previousOwner, shared.id, email, 'editor');
    const recent = await createBoard(page, 'Équipe 2', shared);
    await createBoard(previousOwner, 'Aucun accès');
    await expect.poll(() => Date.now()).toBeGreaterThan(Date.parse(recent.updatedAt));
    const updated = await page.request.patch('/api/boards/' + first.id, { data: { status: 'draft' } });
    expect(updated.status()).toBe(200);

    await page.goto('/');
    await showHome(page, 'Tableaux');
    const sort = page.getByRole('combobox', { name: 'Trier par', exact: true });
    const ownership = page.getByRole('combobox', { name: 'Propriétaire', exact: true });
    const status = page.getByRole('combobox', { name: 'Filtrer par statut', exact: true });
    const titles = page.locator('.board-card-caption > strong');
    const card = name => page.locator('.board-card').filter({ has: page.getByText(name, { exact: true }) });

    await expect(sort).toHaveValue('modified');
    await expect(ownership).toHaveValue('all');
    await expect(titles).toHaveText([first.name, recent.name, shared.name]);
    await sort.selectOption('name');
    await expect(titles).toHaveText([recent.name, first.name, shared.name]);
    await sort.selectOption('created');
    await expect(titles).toHaveText([recent.name, shared.name, first.name]);

    await ownership.selectOption('others');
    await expect(titles).toHaveText([shared.name]);
    await expect(card(shared.name)).toContainText('Éditeur');
    await ownership.selectOption('owned');
    await expect(titles).toHaveText([recent.name, first.name]);
    await status.selectOption('draft');
    await expect(titles).toHaveText([first.name]);
    await ownership.selectOption('others');
    await expect(titles).toHaveCount(0);
    await expect(page.getByText('Aucun tableau ne correspond aux filtres.', { exact: true })).toBeVisible();

    const transferred = await previousOwner.request.post('/api/boards/' + shared.id + '/ownership', { data: { userId: user.id } });
    expect(transferred.status()).toBe(200);
    await page.reload();
    await showHome(page, 'Tableaux');
    await ownership.selectOption('owned');
    await sort.selectOption('created');
    await expect(titles).toHaveText([recent.name, shared.name, first.name]);
    await expect(card(shared.name)).not.toContainText('Éditeur');

    await card(shared.name).click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.locator('.home-mark').click();
    // Le retour retrouve la page quittée et son tri ; les filtres repartent de zéro.
    await expect(page.getByRole('heading', { name: 'Tableaux', exact: true, level: 1 })).toBeVisible();
    await expect(sort).toHaveValue('created');
    await expect(ownership).toHaveValue('all');
    await expect(status).toHaveValue('all');
    await ownership.selectOption('others');
    await expect(titles).toHaveCount(0);
    await ownership.selectOption('owned');
    await sort.selectOption('name');
    await expect(titles).toHaveText([recent.name, first.name, shared.name]);
  } finally {
    await previousOwnerContext.close();
  }
});
