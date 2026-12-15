import { expect, test } from '@playwright/test';
import { makeBoard, register } from './support.mjs';

test('leaving the board after editing saves an automatic version beside named versions', async ({ page }) => {
  await register(page, 'Louise Caron');
  const boardId = await makeBoard(page, 'Versions de l’atelier');
  await page.getByRole('button', { name: 'Note (N)', exact: true }).click();
  await page.getByTestId('board-canvas').click({ position: { x: 185, y: 145 } });
  const editor = page.getByTestId('canvas-text-editor');
  await editor.fill('Repère de l’atelier');
  await editor.press('Control+Enter');
  const path = `/api/boards/${boardId}`;
  await expect.poll(async () => {
    const { objects } = await (await page.request.get(path)).json();
    return objects[0]?.text;
  }).toBe('Repère de l’atelier');
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('.home-mark').click();
  await expect(page.getByRole('heading', { name: 'Mes tableaux' })).toBeVisible();

  const versions = async () => (await (await page.request.get(`${path}/versions`)).json()).versions;
  await expect.poll(async () => (await versions()).filter(version => version.kind === 'automatic').length, { timeout: 12_000 }).toBe(1);
  const automatic = (await versions()).find(version => version.kind === 'automatic');
  expect(automatic.objectCount).toBe(1);
  const named = await page.request.post(`${path}/versions`, { data: { name: 'Point manuel' } });
  expect(named.status()).toBe(201);
  await page.locator('.board-grid').getByRole('button', { name: /^Versions de l’atelier/ }).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await page.locator('#board-options-panel').getByRole('button', { name: 'Historique', exact: true }).click();
  const filter = page.getByRole('combobox', { name: 'Afficher', exact: true });
  const preview = page.getByRole('button', { name: `Aperçu de la version ${automatic.name}`, exact: true });
  await filter.selectOption('manual');
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Aperçu de la version Point manuel' })).toBeVisible();
  await filter.selectOption('automatic');
  await expect(page.getByRole('button', { name: 'Aperçu de la version Point manuel' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enregistrer une version' })).toBeEnabled();
  await preview.click();
  const frozen = page.getByRole('dialog', { name: automatic.name, exact: true });
  await expect(frozen.getByRole('button', { name: 'Repère de l’atelier' })).toBeVisible();
});
