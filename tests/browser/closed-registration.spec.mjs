import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseAccountCommand } from './home-support.mjs';
import { account, request, startServer, temporaryDatabase } from '../product/support.mjs';

test('avec l’inscription fermée, la page de connexion ne propose plus de créer un compte', async ({ page }) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  try {
    const credentials = { email: 'secours@example.test', password: 'Mot-de-passe-de-secours', name: 'Secours' };
    expect((await request(app.url, '/api/auth/register', { method: 'POST', body: credentials })).status).toBe(201);
    await page.goto(app.url);
    await expect(page.getByRole('button', { name: 'Créer un compte', exact: true })).toBeVisible();
    await expect(page.getByText(/^Mot de passe oublié/u)).toContainText('La personne qui gère Canevif');
    await app.close();
    app = await startServer(database.path, { passwordRegistration: false });
    await page.goto(app.url);
    await expect(page.getByRole('heading', { name: 'Ouvrez votre espace' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Créer un compte', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Essayer avec un tableau exemple' })).toHaveCount(0);
    await page.getByLabel('Adresse e-mail').fill(credentials.email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(credentials.password);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  } finally { await app.close(); await database.close(); }
});

test('« Fermer les autres sessions » n’agit pas pour le compte ouvert dans un autre onglet', async ({ page, context, baseURL }) => {
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const first = await request(baseURL, '/api/auth/register', { method: 'POST', body: { ...credentials, name: 'Camille' } });
  const elsewhere = await request(baseURL, '/api/auth/login', { method: 'POST', body: credentials });
  const second = await account(baseURL, 'Nour');
  const use = person => context.addCookies([{ name: 'canevif_session', value: person.cookie.split('=')[1], url: baseURL }]);
  await use(first);
  await page.goto('/');
  await chooseAccountCommand(page, 'Gérer mes sessions');
  const dialog = page.getByRole('dialog', { name: 'Sessions du compte' });
  await dialog.getByRole('button', { name: 'Fermer les autres sessions' }).click();
  await use(second);
  await dialog.getByRole('button', { name: 'Confirmer la fermeture' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Le compte actif a changé');
  expect((await request(baseURL, '/api/boards', { cookie: elsewhere.cookie })).status).toBe(200);
});
