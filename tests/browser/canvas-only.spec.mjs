import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('focus mode keeps local editing available and Escape restores the bars and the entry', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await registerByApi(page, 'Malo Canevas');
  const id = await createBoardByApi(page, 'Canevas seul');
  const snapshot = () => page.request.get(`/api/boards/${id}`).then(response => response.json());
  const before = await snapshot();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const chrome = [page.locator('.board-actions'), page.getByRole('group', { name: 'Présence : 1 personne', exact: true }),
    button(page, 'Options du tableau'), button(page, 'Augmenter le zoom'), button(page, 'Tout afficher (0)')];
  const canvas = page.getByTestId('board-canvas');
  const focusMode = button(page, 'Mode concentration');
  const active = page.getByRole('button', { name: 'Mode concentration', exact: true, pressed: true });
  for (const bar of chrome) await expect(bar).toBeVisible();
  await expect(active).toHaveCount(0);
  await focusMode.press('Enter', { timeout: 5000 });
  for (const bar of chrome) await expect(bar).toBeHidden();
  await expect(page.getByRole('toolbar', { name: 'Outils de tableau' })).toBeVisible();
  await expect(canvas).toBeFocused();
  await expect(active).toBeVisible();
  expect((await snapshot()).revision).toBe(before.revision);

  await canvas.dblclick({ position: { x: 290, y: 280 } });
  await page.getByTestId('canvas-text-editor').fill('Éditer avec le canevas seul');
  await page.getByTestId('canvas-text-editor').press('Escape');
  await expect.poll(async () => (await snapshot()).objects).toEqual([
    expect.objectContaining({ type: 'sticky', text: 'Éditer avec le canevas seul' }),
  ]);
  await expect(active).toBeVisible();
  await canvas.press('Escape');
  await canvas.press('Escape');
  for (const bar of chrome) await expect(bar).toBeVisible();
  await expect(active).toHaveCount(0);
  await expect(focusMode).toBeFocused();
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
    const focusMode = button(reader, 'Mode concentration');
    const active = reader.getByRole('button', { name: 'Mode concentration', exact: true, pressed: true });
    const fit = button(reader, 'Tout afficher (0)');
    await focusMode.click({ timeout: 5000 });
    await expect(active).toBeInViewport();
    await expect(fit).toBeHidden();
    await active.click();
    await expect(active).toHaveCount(0);
    await expect(focusMode).toBeInViewport();
    await expect(fit).toBeVisible();
    await focusMode.click();
    await expect(active).toBeVisible();
    await reader.getByTestId('board-canvas').press('Control+f');
    await expect(reader.getByRole('searchbox', { name: 'Rechercher un objet' })).toBeFocused();
    await expect(active).toHaveCount(0);
    // Sur téléphone, le mode d’accès se lit dans la fiche de présence.
    await expect(reader.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeHidden();
    await button(reader, 'Fermer le volet').click();
    await button(reader, 'Camille Lecture (vous)').click();
    await expect(reader.getByRole('menu', { name: 'Vos options de présence', exact: true })).toBeVisible();
    await expect(reader.locator('.presence-card')).toHaveText(/\(vous\)Lecteur$/u);
  } finally { await context.close(); }
});
