import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { openRoom, showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
async function create(page, path, data) {
  const response = await page.request.post(path, { data });
  expect(response.status(), path).toBe(201);
  return response.json();
}
async function studio(page, rooms) {
  const { organization } = await create(page, '/api/organizations', { name: 'Studio Horizon' });
  for (const name of rooms) await create(page, `/api/organizations/${organization.id}/spaces`, { name });
}
async function roomCommand(page, command) {
  await button(page, 'Actions du salon').click();
  await page.getByRole('menu', { name: 'Actions du salon', exact: true }).getByRole('menuitem', { name: command, exact: true }).click();
}

test('a starred room comes first and joins the favourites page', async ({ page }) => {
  await registerByApi(page, 'Camille Étoile');
  await studio(page, ['Atelier', 'Recherche']);
  await page.goto('/');
  await showHome(page, 'Salons');
  const grid = page.getByRole('list', { name: 'Salons', exact: true });
  const star = button(grid, 'Favori « Recherche »');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'Accès rapide aux salons' }).getByRole('listitem')).toHaveText(['Recherche', 'Atelier']);
  await button(page.getByRole('group', { name: 'Filtrer les salons' }), 'Favoris').click();
  await expect(grid.locator('.room-card')).toHaveCount(1);

  await page.reload();
  await showHome(page, 'Favoris');
  const favorites = page.getByRole('region', { name: 'Salons favoris' });
  await button(favorites, 'Recherche').click();
  await expect(page.getByRole('heading', { name: 'Recherche', level: 1 })).toBeVisible();
  await roomCommand(page, 'Retirer des favoris');
  await showHome(page, 'Favoris');
  await expect(page.getByText('Aucun favori pour l’instant')).toBeVisible();
});

test('a room says what it is for', async ({ page }) => {
  await registerByApi(page, 'Noé Décrit');
  await studio(page, ['Atelier']);
  await page.goto('/');
  await openRoom(page, 'Atelier');
  await roomCommand(page, 'Nom et description');
  const dialog = page.getByRole('dialog', { name: 'Nom et description du salon', exact: true });
  await dialog.getByLabel('Description (facultative)').fill('Les maquettes de la rentrée');
  await button(dialog, 'Enregistrer').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.library-intro')).toContainText('Les maquettes de la rentrée');
  await showHome(page, 'Salons');
  await expect(page.locator('.room-card')).toContainText('Les maquettes de la rentrée');
});
