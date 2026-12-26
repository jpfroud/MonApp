import { expect, test } from '@playwright/test';
import { openBoardMenu, registerByApi } from './support.mjs';
import { openRoom, openSpaceMenu, showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialogNamed = (page, name) => page.getByRole('dialog', { name });
const tile = (page, name) => page.locator('.board-grid > li').filter({ has: page.getByText(name, { exact: true }) });
const quickRooms = page => page.getByRole('list', { name: 'Accès rapide aux salons', exact: true }).getByRole('button');
async function send(page, path, data, method = 'post') {
  const response = await page.request[method](path, { data });
  expect(response.ok(), path).toBe(true);
  return response.json();
}
async function studio(page, names) {
  const { organization } = await send(page, '/api/organizations', { name: 'Studio Horizon' });
  const spaces = [];
  for (const name of names) spaces.push((await send(page, `/api/organizations/${organization.id}/spaces`, { name })).space);
  return { organization, spaces };
}
async function roomCommand(page, command) {
  await button(page, 'Actions du salon').click();
  await page.getByRole('menu', { name: 'Actions du salon', exact: true }).getByRole('menuitem', { name: command, exact: true }).click();
}

test('a room is renamed, then deleted once its boards have a destination', async ({ page }) => {
  await registerByApi(page, 'Camille Range');
  const { spaces: [design, research] } = await studio(page, ['Équipe design', 'Recherche']);
  await send(page, '/api/boards', { name: 'Plan', spaceId: design.id });
  await page.goto('/');
  await openRoom(page, design.name);
  await roomCommand(page, 'Nom et description');
  await dialogNamed(page, 'Nom et description du salon').getByLabel('Nom du salon').fill('Design produit');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Design produit', level: 1 })).toBeVisible();

  await roomCommand(page, 'Supprimer le salon');
  const removal = dialogNamed(page, /^Supprimer/u);
  await expect(removal).toContainText('Ce salon contient 1 tableau. Aucun ne sera effacé.');
  const confirm = button(removal, 'Supprimer le salon');
  await expect(confirm).toBeDisabled();
  await removal.getByLabel('Où vont ses tableaux ?').selectOption(research.id);
  await expect(removal.getByRole('list', { name: 'Ce qui change' })).toContainText('personne ne le perd');
  await confirm.click();
  await expect(removal).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Salons', level: 1 })).toBeVisible();
  await expect(quickRooms(page)).toHaveText(['Recherche']);
  await openRoom(page, 'Recherche');
  await expect(tile(page, 'Plan')).toBeVisible();
  // Vide, un salon se supprime sans rien demander d’autre.
  await send(page, `/api/organizations/${research.organizationId}/spaces`, { name: 'Vide' });
  await page.reload();
  await openRoom(page, 'Vide');
  await roomCommand(page, 'Supprimer le salon');
  await expect(removal).toContainText('Ce salon est vide.');
  await confirm.click();
  await expect(quickRooms(page)).toHaveText(['Recherche']);
});

test('a member leaves a room, then the workspace, after reading what is lost', async ({ page, browser }) => {
  const other = await browser.newPage();
  await registerByApi(other, 'Nour Accueil');
  const { organization, spaces } = await studio(other, ['Équipe design', 'Recherche']);
  const { token } = await send(other, `/api/organizations/${organization.id}/invites`, {});
  await registerByApi(page, 'Sacha Part');
  const { user: { id } } = await (await page.request.get('/api/auth/me')).json();
  await send(page, '/api/organization-invites/redeem', { token });
  for (const space of spaces) await send(other, `/api/spaces/${space.id}/members/${id}`, { role: 'editor' }, 'put');
  await send(page, '/api/boards', { name: 'Budget', spaceId: spaces[0].id });
  await send(page, '/api/boards', { name: 'Carnet' });

  await page.goto('/');
  await openRoom(page, 'Recherche');
  await roomCommand(page, 'Quitter le salon');
  const leaving = dialogNamed(page, /^Quitter/u);
  await expect(leaving).toContainText('Vous ne perdez l’accès à aucun tableau.');
  await button(leaving, 'Quitter le salon').click();
  await expect(quickRooms(page)).toHaveText(['Équipe design']);

  await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Quitter Studio Horizon', exact: true }).click();
  await expect(leaving.getByRole('list', { name: 'Tableaux transmis' }).getByRole('listitem')).toHaveText(['Budget']);
  await expect(leaving).toContainText('devient celui de Nour Accueil');
  await button(leaving, 'Quitter l’espace de travail').click();
  await expect(leaving).toHaveCount(0);
  await expect(page.getByText('Aucun salon pour l’instant')).toBeVisible();
  await showHome(page, 'Tableaux');
  await expect(page.locator('.board-card strong')).toHaveText(['Carnet']);
  await other.goto('/');
  await expect(tile(other, 'Budget')).toBeVisible();
  // Son propriétaire ne quitte pas son espace.
  await expect((await openSpaceMenu(other)).getByRole('menuitem', { name: /^Quitter/u })).toHaveCount(0);
  await other.close();
});

test('the page, the space and the sort survive a reload; the last rooms opened come first', async ({ page }) => {
  await registerByApi(page, 'Lou Retour');
  const { organization } = await studio(page, ['Atelier', 'Équipe design', 'Recherche', 'Ventes', 'Zèbre']);
  await send(page, '/api/boards', { name: 'Avant' });
  await page.goto('/');
  await expect(quickRooms(page)).toHaveText(['Atelier', 'Équipe design', 'Recherche', 'Ventes', 'Zèbre']);
  for (const name of ['Recherche', 'Atelier', 'Zèbre', 'Ventes']) await openRoom(page, name);
  await showHome(page, 'Tableaux');
  await expect(quickRooms(page)).toHaveText(['Ventes', 'Zèbre', 'Atelier', 'Équipe design', 'Recherche']);
  await page.getByLabel('Trier par').selectOption('name');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tableaux', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Trier par')).toHaveValue('name');

  await (await openSpaceMenu(page)).getByRole('menuitemradio', { name: organization.name, exact: true }).click();
  await openRoom(page, 'Recherche');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Recherche', level: 1 })).toBeVisible();
  // Un nouvel onglet s’ouvre sur l’accueil, dans le même espace.
  const tab = await page.context().newPage();
  await tab.goto('/');
  await expect(tab.getByRole('heading', { name: 'Accueil', level: 1 })).toBeVisible();
  await expect(button(tab, `Espace de travail : ${organization.name}`)).toBeVisible();
  await tab.close();
});

test('the avatar of a tile names the person without opening the board; the title menu keeps a favorite', async ({ page }) => {
  await registerByApi(page, 'Mina Tuile');
  const { board } = await send(page, '/api/boards', { name: 'Plan' });
  await page.goto('/');
  const avatar = button(tile(page, 'Plan'), 'Dernière modification par Mina Tuile');
  await avatar.click();
  await expect(tile(page, 'Plan').getByRole('status')).toContainText('Mina Tuile (vous)');
  await page.keyboard.press('Escape');
  await expect(tile(page, 'Plan').getByRole('status')).toHaveCount(0);
  await expect(page).not.toHaveURL(/board=/u);

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(await openBoardMenu(page), 'Ajouter aux favoris').click();
  await expect(page.getByText('Ajouté à vos favoris.')).toBeVisible();
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(button(await openBoardMenu(page), 'Retirer des favoris')).toBeVisible();
  await page.goto('/');
  await showHome(page, 'Favoris');
  await expect(tile(page, 'Plan')).toBeVisible();
});

test('an archived board opens read-only for its owner, who restores it from there', async ({ page, browser }) => {
  await registerByApi(page, 'Noé Archive');
  const { board } = await send(page, '/api/boards', { name: 'Ancien plan' });
  expect((await page.request.delete(`/api/boards/${board.id}`)).ok()).toBe(true);
  await page.goto('/');
  await button(page, 'Tableaux archivés').click();
  await button(dialogNamed(page, 'Tableaux archivés'), 'Ouvrir Ancien plan en lecture seule').click();
  await expect(page.getByRole('heading', { name: 'Ancien plan' })).toBeVisible();
  await expect(page.getByText('Lecture seule.')).toBeVisible();
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  const address = page.url();

  const stranger = await browser.newPage();
  await registerByApi(stranger, 'Robin Autre');
  await stranger.goto(address);
  await expect(stranger.getByRole('alert').first()).toBeVisible();
  await expect(stranger.getByText('Ancien plan')).toHaveCount(0);
  await stranger.close();

  await page.reload();
  await button(page, 'Restaurer').click();
  await button(dialogNamed(page, 'Restaurer le tableau'), 'Restaurer en privé').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
});
