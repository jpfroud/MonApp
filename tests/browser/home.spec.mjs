import { expect, test } from '@playwright/test';
import { chooseLibraryImport, openBoardMenu, registerByApi } from './support.mjs';
import { openRoom, showHome } from './home-support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const card = (page, name) => page.locator('.board-card').filter({ has: page.getByText(name, { exact: true }) });
const create = async (page, path, data) => {
  const response = await page.request.post(path, { data });
  expect(response.status()).toBe(201);
  return response.json();
};

test('home lists opened boards first, then changed ones, and each page keeps its own boards', async ({ page }) => {
  await registerByApi(page, 'Camille Accueil');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Votre espace est prêt' })).toBeVisible();
  const { organization } = await create(page, '/api/organizations', { name: 'Studio Horizon' });
  const { space } = await create(page, `/api/organizations/${organization.id}/spaces`, { name: 'Recherche' });
  const { board: plan } = await create(page, '/api/boards', { name: 'Plan de saison' });
  await create(page, '/api/boards', { name: 'Entretiens', spaceId: space.id });
  await page.goto(`/?board=${plan.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('.home-mark').click();

  await expect(page.getByRole('region', { name: 'Ouverts récemment' }).locator('.board-card')).toHaveText(/Plan de saison/u);
  await expect(page.getByRole('region', { name: 'Modifiés récemment' }).locator('.board-card')).toHaveText(/Entretiens.*Recherche/u);
  await showHome(page, 'Récents');
  await expect(page.locator('.board-card')).toHaveText(/Plan de saison/u);
  await showHome(page, 'Favoris');
  await expect(page.getByRole('heading', { name: 'Aucun favori pour l’instant' })).toBeVisible();
  await showHome(page, 'Tableaux');
  await expect(page.locator('.board-card')).toHaveCount(2);
  await openRoom(page, 'Recherche');
  await expect(page.locator('.board-card')).toHaveText(/Entretiens/u);

  await button(page, 'Nouveau tableau').click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau tableau', exact: true });
  await expect(dialog.getByLabel('Emplacement')).toHaveValue(space.id);
  await dialog.getByLabel('Nom du tableau').fill('Synthèse');
  await button(dialog, 'Créer le tableau').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const id = new URL(page.url()).searchParams.get('board');
  expect((await (await page.request.get(`/api/boards/${id}?metadata=1`)).json()).board.spaceId).toBe(space.id);

  // Depuis un tableau, la même fenêtre propose le salon courant.
  const menu = await openBoardMenu(page);
  await button(menu, 'Nouveau tableau').click();
  await expect(dialog.getByLabel('Emplacement')).toHaveValue(space.id);
  await dialog.getByLabel('Emplacement').selectOption('');
  await dialog.getByLabel('Nom du tableau').fill('Brouillon');
  await button(dialog, 'Créer le tableau').click();
  await expect(page.getByRole('heading', { name: 'Brouillon' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('board')).not.toBe(id);
});

test('tile menu shares, documents, copies and archives a board without opening it', async ({ page }) => {
  await registerByApi(page, 'Noé Tuile');
  await create(page, '/api/boards', { name: 'Feuille de route' });
  await page.goto('/');
  const choose = async (name, label) => {
    await button(page, `Actions de « ${name} »`).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  };
  await choose('Feuille de route', 'Partager');
  const share = page.getByRole('dialog', { name: 'Partager le tableau', exact: true });
  await expect(share.getByText('Noé Tuile').first()).toBeVisible();
  await button(share, 'Terminé').click();
  await choose('Feuille de route', 'Informations');
  const details = page.getByRole('dialog', { name: 'Informations du tableau', exact: true });
  await details.getByLabel('Statut du tableau').selectOption('approved');
  await button(details, 'Enregistrer').click();
  await expect(card(page, 'Feuille de route')).toContainText('Approuvé');
  await choose('Feuille de route', 'Dupliquer');
  await expect(card(page, 'Feuille de route (copie)')).toBeVisible();
  await choose('Feuille de route', 'Archiver');
  await button(page.getByRole('dialog', { name: 'Archiver le tableau', exact: true }), 'Confirmer l’archivage').click();
  await expect(card(page, 'Feuille de route')).toHaveCount(0);
  await expect(card(page, 'Feuille de route (copie)')).toBeVisible();
  await expect(page).toHaveURL(/\/$/u);
});

test('central search proposes boards and rooms from the keyboard', async ({ page }) => {
  await registerByApi(page, 'Lina Recherche');
  const { organization } = await create(page, '/api/organizations', { name: 'Studio Horizon' });
  await create(page, `/api/organizations/${organization.id}/spaces`, { name: 'Équipe été' });
  const { board } = await create(page, '/api/boards', { name: 'Bilan d’été' });
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Rechercher un tableau', exact: true });
  const options = page.getByRole('listbox', { name: 'Propositions' }).getByRole('option');
  await search.fill('ete');
  await expect(options).toHaveText([/Bilan d’été/u, /Équipe été.*Salon/u, /Chercher « ete » partout/u]);
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: 'Équipe été', level: 1 })).toBeVisible();
  await search.fill('ete');
  await search.press('Enter');
  await expect(page.getByRole('region', { name: 'Tableaux trouvés' }).locator('.board-card')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Salons trouvés' }).getByRole('button', { name: 'Équipe été' })).toBeVisible();
  await search.fill('bilan');
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page).toHaveURL(new RegExp(`board=${board.id}`, 'u'));
});

test('home fits 390 px and its navigation opens over the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Alix Mobile');
  await create(page, '/api/boards', { name: 'Un titre assez long pour être coupé sur un petit écran' });
  await page.goto('/');
  await expect(page.locator('.board-card')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const opener = button(page, 'Ouvrir la navigation');
  await opener.click();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await opener.click();
  await showHome(page, 'Salons');
  await expect(page.getByRole('heading', { name: 'Aucun salon pour l’instant' })).toBeVisible();
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  await chooseLibraryImport(page, 'Mermaid');
  await expect(page.getByRole('dialog', { name: 'Importer un diagramme Mermaid' })).toBeVisible();
});
