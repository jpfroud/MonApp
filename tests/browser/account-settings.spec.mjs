import { expect, test } from '@playwright/test';
import { register, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test('the account settings are pages with their own address, reached from the account menu', async ({ page }) => {
  const email = await register(page, 'Zoé Lambert');
  await button(page, 'Mon compte').click();
  await page.getByRole('menuitem', { name: 'Réglages du compte', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profil');
  await expect(page).toHaveURL(/#compte=profil$/u);
  const main = page.getByRole('main');
  await expect(main.getByText(email)).toBeVisible();
  await main.getByLabel('Nom', { exact: true }).fill('Zoé Lambert-Roy');
  await button(main, 'Enregistrer le nom').click();
  await expect(main.getByText('Nom enregistré.')).toBeVisible();

  const pages = page.getByRole('navigation', { name: 'Réglages du compte' });
  await expect(pages.getByText('Zoé Lambert-Roy')).toBeVisible();
  await pages.getByRole('link', { name: 'Navigation', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Navigation');
  await main.getByRole('radio', { name: /^Pavé tactile/u }).check();
  await page.reload();
  await expect(main.getByRole('radio', { name: /^Pavé tactile/u })).toBeChecked();

  await pages.getByRole('link', { name: 'Notifications', exact: true }).click();
  const cards = main.getByRole('checkbox', { name: 'Carte attribuée, dans Canevif' });
  await expect(cards).toBeChecked();
  await cards.click();
  await expect(main.getByText('Préférences enregistrées.')).toBeVisible();
  await page.reload();
  await expect(cards).not.toBeChecked();

  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Navigation');
  await button(pages, 'Retour à l’accueil').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accueil');
  await expect(page).not.toHaveURL(/compte=/u);
});

test('after a workspace is created, a new board goes there and not to the personal boards', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/#compte=espaces');
  await button(page, 'Créer un espace').click();
  await page.getByLabel('Nom de l’organisation').fill('Studio Horizon');
  await button(page, 'Enregistrer l’organisation').click();
  await expect(button(page, 'Espace de travail : Studio Horizon')).toBeVisible();

  await page.locator('#create-board').click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau tableau' });
  await expect(dialog.getByLabel('Emplacement').locator('option:checked')).toHaveText('Studio Horizon, sans salon');
  await expect(dialog.getByText(/rangé dans Studio Horizon/u)).toBeVisible();
  await dialog.getByLabel('Nom du tableau').fill('Feuille de route');
  await button(dialog, 'Créer le tableau').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const { organizations } = await (await page.request.get('/api/organizations')).json();
  const { boards } = await (await page.request.get('/api/boards')).json();
  expect(boards.map(({ name, organizationId }) => [name, organizationId])).toEqual([['Feuille de route', organizations[0].id]]);
});
