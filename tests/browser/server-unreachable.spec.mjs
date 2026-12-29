// Le serveur manque un instant, le temps d’un pod remplacé : la page le dit dans sa langue, jamais avec le message technique du navigateur.
import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });
const unreachable = 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.';

test('un tableau et un salon demandés sans serveur disent quoi faire, puis s’ouvrent', async ({ page }) => {
  await registerByApi(page, 'Anne Relance');
  const board = await createBoardByApi(page, 'Tableau à rouvrir');
  let away = true;
  await page.route(url => url.pathname.startsWith(`/api/boards/${board}`) || url.pathname === '/api/organizations', route => away ? route.abort('connectionfailed') : route.continue());
  await page.goto(`/?board=${board}`);
  await expect(page.getByRole('alert')).toHaveText(unreachable);
  away = false;
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  away = true;
  await page.goto('/');
  await expect(page.getByText(unreachable, { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/Failed to fetch|NetworkError|Load failed/u)).toHaveCount(0);
});

test('une session valable ne passe pas pour finie quand le serveur manque à l’ouverture', async ({ page }) => {
  await registerByApi(page, 'Anne Session');
  const board = await createBoardByApi(page, 'Toujours connectée');
  let away = true;
  await page.route('**/api/auth/me', route => away ? route.fulfill({ status: 503, body: 'Service Unavailable' }) : route.continue());
  await page.goto(`/?board=${board}`);
  await expect(page.getByRole('alert')).toHaveText(unreachable);
  await expect(page.getByRole('button', { name: 'Se connecter', exact: true })).toHaveCount(0);
  away = false;
  // Le serveur revenu, la page reprend d’elle-même, à la même adresse.
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  expect(new URL(page.url()).searchParams.get('board')).toBe(board);
});

test('une invitation attend le serveur sans se perdre, et la connexion reste possible s’il ne lit plus les sessions', async ({ page }) => {
  await registerByApi(page, 'Anne Invitation');
  await page.context().clearCookies();
  let away = true;
  await page.route('**/api/auth/me', route => away ? route.abort('connectionfailed') : route.continue());
  const invitation = `/#invite=${'a'.repeat(43)}`;
  await page.goto(invitation);
  await expect(page.getByRole('alert')).toHaveText(unreachable);
  await page.evaluate(() => { window.samePage = true; });
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(unreachable);
  expect(await page.evaluate(() => [window.samePage, location.hash])).toEqual([true, invitation.slice(1)]);
  // Après plusieurs échecs, l’écran de connexion se demande : un accès de secours n’est jamais fermé.
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click({ timeout: 30_000 });
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
  away = false;
});

test('la connexion demandée n’attend pas un serveur qui accepte la demande sans répondre', async ({ page }) => {
  let reads = 0;
  await page.route('**/api/auth/me', route => { reads += 1; if (reads <= 4) return route.abort('connectionfailed'); });
  await page.goto('/');
  await expect.poll(() => reads, { timeout: 40_000 }).toBe(5);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible({ timeout: 2000 });
});

test('une lecture partie vers un serveur éteint, que personne ne refuse, repart seule', async ({ page }) => {
  await registerByApi(page, 'Anne Muette');
  await createBoardByApi(page, 'Tableau attendu');
  let asked = 0;
  // La première reste sans réponse, comme vers un pod qui vient de partir.
  await page.route(url => url.pathname === '/api/boards', route => ++asked === 1 ? undefined : route.continue());
  await page.goto('/');
  await expect(page.getByText('Tableau attendu').first()).toBeVisible({ timeout: 12_000 });
  expect(asked).toBeGreaterThan(1);
  await expect(page.getByText(unreachable, { exact: false })).toHaveCount(0);
});
