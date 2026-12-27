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
