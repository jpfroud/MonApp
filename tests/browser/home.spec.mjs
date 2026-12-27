import { expect, test } from '@playwright/test';
import { chooseLibraryImport, openBoardMenu, registerByApi, sharingView } from './support.mjs';
import { chooseAccountCommand, chooseOrganization, openRoom, showHome, spaceButton } from './home-support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });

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
  const share = page.getByRole('dialog', { name: /^Partager « /u });
  await sharingView(share, 'people');
  await expect(share.getByText('Noé Tuile').first()).toBeVisible();
  await button(share, 'Fermer').click();
  await choose('Feuille de route', 'Informations');
  const details = page.getByRole('dialog', { name: 'Informations du tableau', exact: true });
  await details.getByLabel('Statut du tableau').selectOption('approved');
  await button(details, 'Enregistrer').click();
  await expect(card(page, 'Feuille de route')).toContainText('Approuvé');
  await choose('Feuille de route', 'Dupliquer');
  await button(page.getByRole('dialog', { name: 'Dupliquer le tableau', exact: true }), 'Dupliquer').click();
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
  await expect(page.getByRole('region', { name: 'Salons trouvés' }).getByRole('button', { name: 'Équipe été', exact: true })).toBeVisible();
  await search.fill('bilan');
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page).toHaveURL(new RegExp(`board=${board.id}`, 'u'));
});

test('a room found by search opens with its boards, whatever organization is chosen', async ({ page }) => {
  await registerByApi(page, 'Iris Salons');
  const [near, far] = [await create(page, '/api/organizations', { name: 'Atelier Nord' }), await create(page, '/api/organizations', { name: 'Atelier Sud' })];
  await create(page, `/api/organizations/${near.organization.id}/spaces`, { name: 'Salon proche' });
  const { space } = await create(page, `/api/organizations/${far.organization.id}/spaces`, { name: 'Salon lointain' });
  const object = { id: crypto.randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Contenu', fill: '#ffe682' };
  await create(page, '/api/boards', { name: 'Bilan partagé', spaceId: space.id });
  await create(page, '/api/boards/import', { name: 'Tableau rempli', objects: [object], comments: [] });
  await page.goto('/');
  await expect(card(page, 'Tableau rempli').locator('[data-preview]')).toHaveAttribute('data-preview', 'content');
  await expect(card(page, 'Bilan partagé').locator('[data-preview]')).toHaveAttribute('data-preview', 'empty');
  await chooseOrganization(page, near.organization.id);
  await page.getByRole('combobox', { name: 'Rechercher un tableau', exact: true }).fill('lointain');
  await page.getByRole('option', { name: /Salon lointain/u }).click();
  await expect(page.getByRole('heading', { name: 'Salon lointain', level: 1 })).toBeVisible();
  await expect(card(page, 'Bilan partagé')).toBeVisible();
  await chooseOrganization(page, '');
  await expect(page.locator('.room-card')).toHaveCount(2);
  await button(page, 'Je consulte').click();
  await expect(page.locator('.room-card')).toHaveCount(0);
  await button(page, 'J’y crée').click();
  await expect(page.locator('.room-card')).toHaveCount(2);

  // Une panne au retour de la fenêtre garde la page de réglages et ce qui y est saisi.
  await openRoom(page, 'Salon proche');
  await button(page, 'Accès et réglages').click();
  await page.getByText('Membres du salon « Salon proche »', { exact: true }).click();
  await page.route('**/api/organizations', route => route.fulfill({ status: 500, json: {} }));
  const failed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/organizations');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await failed;
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page.locator('details[open]').getByText('Membres du salon « Salon proche »', { exact: true })).toBeVisible();
});

test('a slow creation cannot be dismissed, and a missing room asks for an explicit place', async ({ page }) => {
  await registerByApi(page, 'Sacha Lenteur');
  const { organization } = await create(page, '/api/organizations', { name: 'Studio Horizon' });
  const { space } = await create(page, `/api/organizations/${organization.id}/spaces`, { name: 'Recherche' });
  const { board } = await create(page, '/api/boards', { name: 'Départ', spaceId: space.id });
  await page.route('**/api/organizations/*/spaces', route => route.fulfill({ status: 500, json: {} }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(await openBoardMenu(page), 'Nouveau tableau').click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau tableau', exact: true });
  await expect(dialog.getByText('Le salon actuel n’est pas disponible pour créer un tableau.')).toBeVisible();
  await dialog.getByLabel('Nom du tableau').fill('Suite');
  await expect(button(dialog, 'Créer le tableau')).toBeDisabled();
  await dialog.getByLabel('Emplacement').selectOption('');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/boards', async route => { await held; await route.continue(); });
  await button(dialog, 'Créer le tableau').click();
  await expect(button(dialog, 'Annuler')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  release();
  await expect(page.getByRole('heading', { name: 'Suite' })).toBeVisible();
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
  const [help] = await Promise.all([page.context().waitForEvent('page'), chooseAccountCommand(page, 'Aide (nouvel onglet)')]);
  await expect(help.getByRole('heading', { name: 'Que voulez-vous faire ?', exact: true })).toBeVisible();
  await help.close();
  await chooseLibraryImport(page, 'Mermaid');
  await expect(page.getByRole('dialog', { name: 'Importer un diagramme Mermaid' })).toBeVisible();
});

test('creating the first space leaves the keyboard on the next step', async ({ page }) => {
  await registerByApi(page, 'Iris Salons');
  await page.goto('/');
  await showHome(page, 'Salons');
  await button(page.getByRole('main'), 'Nouveau salon').click();
  await page.getByLabel('Nom du salon').fill('Recherche');
  await page.getByLabel('Nom de l’espace de travail').fill('Atelier Nord');
  await page.keyboard.press('Enter');
  const heading = page.getByRole('heading', { name: 'Recherche', exact: true, level: 1 });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await chooseOrganization(page, { label: 'Atelier Nord' });
});

test('a home left open is emptied when the person signs out in another window', async ({ page }) => {
  await registerByApi(page, 'Camille Partie');
  expect((await page.request.post('/api/boards', { data: { name: 'Plan confidentiel' } })).status()).toBe(201);
  await page.goto('/');
  await expect(page.getByText('Plan confidentiel').first()).toBeVisible();
  // L’autre fenêtre partage la session. Celle-ci ne reçoit ni clic ni retour du focus.
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await expect(page.getByText('Plan confidentiel')).toHaveCount(0, { timeout: 15_000 });
});

test('long, emoji and right-to-left names stay in their column', async ({ page }) => {
  await registerByApi(page, 'Zoé 🎉 Müller');
  const { organization } = await create(page, '/api/organizations', { name: 'Un espace de travail au nom vraiment très long, plus large que la colonne' });
  await create(page, `/api/organizations/${organization.id}/spaces`, { name: 'Un salon au nom vraiment très long, plus large lui aussi que la colonne' });
  await create(page, '/api/boards', { name: 'لوحة التخطيط السنوي' });
  await page.goto('/');
  await expect(page.locator('.home-account .avatar')).toHaveAttribute('data-initials', 'ZM');
  await expect(page.locator('.board-card-caption strong')).toHaveCSS('direction', 'rtl');
  await page.locator('.board-card').click();
  await expect(page.locator('.board-title button > span')).toHaveCSS('direction', 'rtl');
  await page.goto('/');
  await chooseOrganization(page, organization.id);
  const side = page.getByRole('navigation', { name: 'Navigation de l’accueil', exact: true });
  await expect(side.locator('.home-side-rooms .home-entry')).toBeVisible();
  expect(await side.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});
