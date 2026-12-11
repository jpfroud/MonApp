import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('hiding board controls keeps local editing available and Escape restores the entry', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await registerByApi(page, 'Malo Canevas');
  const id = await createBoardByApi(page, 'Canevas seul');
  const snapshot = () => page.request.get(`/api/boards/${id}`).then(response => response.json());
  const before = await snapshot();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const chrome = page.locator('.board-header');
  const canvas = page.getByTestId('board-canvas');
  const hide = button(page, 'Masquer les commandes');
  const restore = button(page, 'Afficher les commandes');
  await hide.press('Enter', { timeout: 5000 });
  await expect(chrome).toBeHidden();
  await expect(page.getByRole('toolbar', { name: 'Outils de tableau' })).toBeHidden();
  await expect(canvas).toBeFocused();
  await expect(restore).toBeVisible();
  expect((await snapshot()).revision).toBe(before.revision);

  await canvas.dblclick({ position: { x: 290, y: 280 } });
  await page.getByTestId('canvas-text-editor').fill('Éditer avec le canevas seul');
  await button(page, 'Terminer').click();
  await expect.poll(async () => (await snapshot()).objects).toEqual([
    expect.objectContaining({ type: 'sticky', text: 'Éditer avec le canevas seul' }),
  ]);
  await expect(restore).toBeVisible();
  await canvas.press('Escape');
  await canvas.press('Escape');
  await expect(chrome).toBeVisible();
  await expect(hide).toBeFocused();
});

test('a reader can restore the compact controls and open a keyboard search', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 820 } });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Canevas'), registerByApi(reader, 'Camille Lecture')]);
    const id = await createBoardByApi(page, 'Canevas en lecture');
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const hide = button(reader, 'Masquer les commandes');
    const restore = button(reader, 'Afficher les commandes');
    await hide.click({ timeout: 5000 });
    await expect(restore).toBeInViewport();
    await restore.click();
    await expect(hide).toBeInViewport();
    await hide.click();
    await reader.getByTestId('board-canvas').press('Control+f');
    await expect(reader.getByRole('searchbox', { name: 'Rechercher un objet' })).toBeFocused();
    await expect(restore).toHaveCount(0);
    await expect(reader.getByText('Lecture seule', { exact: true }).first()).toBeVisible();
  } finally { await context.close(); }
});
