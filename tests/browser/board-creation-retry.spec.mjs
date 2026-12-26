import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

// Le service worker reprendrait la demande avant la coupure simulée.
test.use({ serviceWorkers: 'block' });

test('une création dont la réponse se perd se recommence sans doubler le tableau', async ({ page }) => {
  await registerByApi(page, 'Camille Coupure');
  await page.goto('/');
  let lost = 0;
  await page.route('**/api/boards', async route => {
    if (route.request().method() !== 'POST' || lost) return route.continue();
    lost++;
    await route.fetch();
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Nouveau tableau', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau tableau', exact: true });
  await dialog.getByRole('textbox', { name: 'Nom du tableau', exact: true }).fill('Une seule fois');
  await dialog.getByRole('button', { name: 'Créer le tableau', exact: true }).click();
  const title = page.getByRole('heading', { name: 'Une seule fois', exact: true });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Créer le tableau', exact: true }).click();
  await expect(title).toBeVisible();
  const { boards } = await (await page.request.get('/api/boards')).json();
  expect(boards.filter(({ name }) => name === 'Une seule fois')).toHaveLength(1);
});
