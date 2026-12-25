import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardSearch, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const plan = page => page.getByRole('complementary', { name: 'Rechercher', exact: true });
const sidebar = page => page.locator('#board-app .side-panel');

// Les choix de disposition et de volet à l’ouverture ont été retirés : le groupe ne garde que les gestes de navigation.
async function expectNoLayoutChoice(page) {
  const navigation = await showBoardOptionsGroup(page, 'Navigation');
  await expect(button(navigation, 'Cliquer et glisser pour déplacer la vue')).toBeVisible();
  await expect(navigation.getByRole('combobox')).toHaveCount(0);
  await expect(navigation.getByText(/volet|barre d’outils/iu)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(navigation).toHaveCount(0);
}

async function openBoard(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

test('no panel opens at startup, even after one was left open, and explicit canvas actions remain available', async ({ browser, page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Démarrage du tableau');
  const first = await createBoardByApi(page, 'Plan et canevas');
  await openBoard(page, first);
  await expect(sidebar(page)).toHaveCount(0);

  await expectNoLayoutChoice(page);
  await expect(sidebar(page)).toHaveCount(0);
  await openBoardSearch(page);
  await expect(sidebar(page)).toHaveCount(1);

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sidebar(page)).toHaveCount(0);
  await openBoardSearch(page);
  await expect(plan(page)).toBeVisible();
  await button(plan(page), 'Fermer le volet').click();
  await expect(sidebar(page)).toHaveCount(0);

  await page.getByTestId('board-canvas').press('Control+f');
  await expect(plan(page).getByRole('searchbox', { name: 'Rechercher un objet' })).toBeFocused();
  await button(plan(page), 'Fermer le volet').click();
  await button(page, 'Commentaires').click();
  await expect(page.getByRole('complementary', { name: 'Commentaires', exact: true })).toBeVisible();

  const second = await createBoardByApi(page, 'Disposition indépendante du tableau');
  await openBoard(page, second);
  await expect(sidebar(page)).toHaveCount(0);

  // A reader in the same browser storage gets the same closed layout.
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const readerContext = await browser.newContext({ baseURL });
  try {
    expect((await readerContext.request.post('/api/auth/register', { data: { ...credentials, name: 'Autre compte sur cet appareil' } })).status()).toBe(201);
    await grantByApi(page, first, credentials.email, 'viewer');
  } finally { await readerContext.close(); }
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  expect((await page.request.post('/api/auth/login', { data: credentials })).ok()).toBe(true);
  await openBoard(page, first);
  await expect(sidebar(page)).toHaveCount(0);
  await expectNoLayoutChoice(page);
  await openBoardSearch(page);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sidebar(page)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(sidebar(page)).toHaveCount(0);
  await openBoardSearch(page);
  await expect(plan(page)).toBeVisible();
});


test('stored choices from the former layout stay unused after reopening, account switching and compact view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const old = { name: 'Compte avec disposition historique', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const registered = await page.request.post('/api/auth/register', { data: old });
  expect(registered.status()).toBe(201);
  const { user } = await registered.json();
  const boardId = await createBoardByApi(page, 'Canevas avec préférences enregistrées');
  await page.goto('/');
  await expect(page.locator('#create-board')).toBeVisible();
  await page.evaluate(id => {
    localStorage.setItem(`canevif.canvas-dock-placement.v1:${id}`, 'bottom');
    localStorage.setItem(`canevif.canvas-startup-panel.v1:${id}`, 'outline');
  }, user.id);
  const dock = page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
  await openBoard(page, boardId);
  await expect(dock).toHaveAttribute('aria-orientation', 'vertical');
  await expect(sidebar(page)).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(dock).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(sidebar(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(dock).toHaveAttribute('aria-orientation', 'vertical');
  await expect(sidebar(page)).toHaveCount(0);

  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  await registerByApi(page, 'Nouveau compte sur le même navigateur');
  const freshBoard = await createBoardByApi(page, 'Canevas du nouveau compte');
  await openBoard(page, freshBoard);
  await expect(dock).toHaveAttribute('aria-orientation', 'vertical');
  await expect(sidebar(page)).toHaveCount(0);
  expect((await page.request.post('/api/auth/logout')).ok()).toBe(true);
  expect((await page.request.post('/api/auth/login', { data: { email: old.email, password: old.password } })).ok()).toBe(true);
  await openBoard(page, boardId);
  await expect(dock).toHaveAttribute('aria-orientation', 'vertical');
  await expect(sidebar(page)).toHaveCount(0);
  expect(await page.evaluate(id => [localStorage.getItem(`canevif.canvas-dock-placement.v1:${id}`), localStorage.getItem(`canevif.canvas-startup-panel.v1:${id}`)], user.id)).toEqual(['bottom', 'outline']);
});
