import { expect, test } from '@playwright/test';
import { armTool, makeBoard, register, openVersionHistory, automaticVersionName, openVersionDetails } from './support.mjs';

test('leaving the board after editing saves an automatic version beside named versions', async ({ page }) => {
  await register(page, 'Louise Caron');
  const boardId = await makeBoard(page, 'Versions de l’atelier');
  await armTool(page, 'n');
  await page.getByTestId('board-canvas').click({ position: { x: 640, y: 300 } });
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
  await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();

  const versions = async () => (await (await page.request.get(`${path}/versions`)).json()).versions;
  await expect.poll(async () => (await versions()).filter(version => version.kind === 'automatic').length, { timeout: 12_000 }).toBe(1);
  const automatic = (await versions()).find(version => version.kind === 'automatic');
  expect(automatic.objectCount).toBe(1);
  const named = await page.request.post(`${path}/versions`, { data: { name: 'Point manuel' } });
  expect(named.status()).toBe(201);
  await page.locator('.board-grid').getByRole('button', { name: /^Versions de l’atelier/ }).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const history = await openVersionHistory(page);
  const filter = history.getByRole('combobox', { name: 'Afficher', exact: true });
  const slider = history.getByRole('slider', { name: 'Version affichée' });
  const flag = history.getByRole('button', { name: 'Afficher la version Point manuel', exact: true });
  await expect(slider).toHaveAttribute('max', '2');
  await filter.selectOption('manual');
  await expect(slider).toHaveAttribute('max', '1');
  await expect(flag).toBeVisible();
  await filter.selectOption('automatic');
  await expect(slider).toHaveAttribute('max', '1');
  await expect(flag).toHaveCount(0);
  await expect(history.getByRole('button', { name: 'Enregistrer une version' })).toBeEnabled();
  const frozen = await openVersionDetails(page, await automaticVersionName(page, automatic));
  await expect(frozen.getByRole('button', { name: 'Repère de l’atelier' })).toBeVisible();
});
