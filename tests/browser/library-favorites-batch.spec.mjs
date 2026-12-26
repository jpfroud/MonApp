import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';
import { showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block' });

test('marks visible selected boards as favorites and retries only the failed member of the batch', async ({ page }) => {
  await registerByApi(page, 'Anne Favoris');
  const firstId = await createBoardByApi(page, 'Atelier Azur');
  const secondId = await createBoardByApi(page, 'Atelier Opale');
  const controlId = await createBoardByApi(page, 'Cahier Quartz');
  const calls = [];
  let rejectSecond = true;
  await page.route(/\/api\/boards\/[^/]+\/favorite$/u, async route => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split('/').at(-2);
    calls.push({ id, method: request.method() });
    if (rejectSecond && id === secondId) {
      rejectSecond = false;
      await route.fulfill({ status: 409, json: { code: 'favorite_retry', message: 'Réessayez ce favori.' } });
      return;
    }
    await route.continue();
  });
  const favorites = async () => {
    const response = await page.request.get('/api/boards');
    expect(response.ok()).toBe(true);
    return (await response.json()).boards.filter(board => board.favorite).map(board => board.id).sort();
  };
  await page.goto('/');
  await showHome(page, 'Tableaux');
  const select = page.getByRole('button', { name: 'Sélectionner des tableaux', exact: true });
  await expect(select).toBeVisible();
  await select.press('Enter');
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  const panel = page.getByRole('group', { name: 'Favoris des tableaux sélectionnés', exact: true });
  const add = panel.getByRole('button', { name: 'Ajouter aux favoris', exact: true });
  const remove = panel.getByRole('button', { name: 'Retirer des favoris', exact: true });
  const board = name => page.getByRole('checkbox', { name: 'Sélectionner « ' + name + ' »', exact: true });
  await expect(add).toBeDisabled();
  await board('Atelier Azur').press('Space');
  await board('Atelier Opale').check();
  await expect(panel).toContainText('2 tableaux sélectionnés');
  await expect(board('Cahier Quartz')).not.toBeChecked();
  await add.press('Enter');
  await expect(panel.getByRole('status')).toHaveText('1 tableau mis à jour.');
  await expect(page.getByRole('alert')).toContainText('Réessayez ce favori.');
  await expect.poll(favorites).toEqual([firstId]);
  expect(calls.map(call => call.id).sort()).toEqual([firstId, secondId].sort());

  await add.press('Enter');
  await expect(add).toBeDisabled();
  await expect.poll(favorites).toEqual([firstId, secondId].sort());
  expect(calls.slice(2)).toEqual([{ id: secondId, method: 'PUT' }]);
  await remove.click();
  await expect(panel.getByRole('status')).toHaveText('2 tableaux mis à jour.');
  await expect.poll(favorites).toEqual([]);
  expect(calls.filter(call => call.method === 'DELETE').map(call => call.id).sort()).toEqual([firstId, secondId].sort());
  expect(calls.some(call => call.id === controlId)).toBe(false);
  await select.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /^Sélectionner « /u })).toHaveCount(0);
});
