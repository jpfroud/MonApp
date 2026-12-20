import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const plan = page => page.getByRole('complementary', { name: 'Plan du tableau', exact: true });
const sidebar = page => page.locator('#board-app > main > .side-panel');

async function openNavigation(page) {
  await button(page, 'Options du tableau').click();
  await button(page, 'Navigation du canevas').click();
  return page.getByRole('dialog', { name: 'Navigation du canevas', exact: true });
}

async function openBoard(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('startup panel is a local account preference and explicit canvas actions remain available', async ({ browser, page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Démarrage du tableau');
  const first = await createBoardByApi(page, 'Plan et canevas');
  await openBoard(page, first);
  await expect(plan(page)).toBeVisible();

  let settings = await openNavigation(page);
  const choice = settings.getByRole('combobox', { name: 'Volet droit à l’ouverture', exact: true });
  await expect(choice).toHaveValue('outline');
  await choice.selectOption('closed');
  await button(settings, 'Terminé').click();
  await expect(plan(page)).toBeVisible();

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sidebar(page)).toHaveCount(0);
  await button(page, 'Rechercher').click();
  await expect(plan(page)).toBeVisible();
  await button(plan(page), 'Fermer le volet').click();
  await expect(sidebar(page)).toHaveCount(0);

  await page.getByTestId('board-canvas').press('Control+f');
  await expect(plan(page).getByRole('searchbox', { name: 'Rechercher un objet' })).toBeFocused();
  await button(plan(page), 'Fermer le volet').click();
  await button(page, 'Ouvrir les commentaires').click();
  await expect(page.getByRole('complementary', { name: 'Commentaires', exact: true })).toBeVisible();

  const second = await createBoardByApi(page, 'Disposition indépendante du tableau');
  await openBoard(page, second);
  await expect(sidebar(page)).toHaveCount(0);

  // A reader in the same browser storage retains an independent preference.
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const readerContext = await browser.newContext({ baseURL });
  try {
    expect((await readerContext.request.post('/api/auth/register', { data: { ...credentials, name: 'Autre compte sur cet appareil' } })).status()).toBe(201);
    await grantByApi(page, first, credentials.email, 'viewer');
  } finally { await readerContext.close(); }
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  expect((await page.request.post('/api/auth/login', { data: credentials })).ok()).toBe(true);
  await openBoard(page, first);
  await expect(plan(page)).toBeVisible();
  settings = await openNavigation(page);
  const readerChoice = settings.getByRole('combobox', { name: 'Volet droit à l’ouverture', exact: true });
  await expect(readerChoice).toHaveValue('outline');
  await readerChoice.selectOption('closed');
  await button(settings, 'Terminé').click();
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sidebar(page)).toHaveCount(0);
  settings = await openNavigation(page);
  await readerChoice.selectOption('outline');
  await button(settings, 'Terminé').click();
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(plan(page)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sidebar(page)).toHaveCount(0);
  await button(page, 'Rechercher').click();
  await expect(plan(page)).toBeVisible();
});
