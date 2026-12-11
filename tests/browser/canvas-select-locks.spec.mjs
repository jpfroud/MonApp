import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test('select all separates editable objects from explicitly included locks', async ({ page }) => {
  await registerByApi(page, 'Malo Sélection');
  const groupId = randomUUID();
  const note = (text, x, details = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y: -70, w: 105, h: 95, ...details });
  const objects = [
    note('Proposition', -380), note('Question ouverte', -250),
    note('Consigne verrouillée', -120, { locked: true }),
    note('Élément du groupe', 20, { groupId }),
    note('Verrou du groupe', 150, { groupId, locked: true }),
    note('Hors du canevas', 7900),
    note('Transparent', 380, { opacity: 0 }),
  ];
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Sélection et verrous', objects },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(path)).json();
  const bounded = await page.request.patch(path + '/appearance/canvas-bounds', {
    headers: { 'X-MonApp-Account': user.id },
    data: { expectedVersion: 0, bounds: { width: 12000, height: 6000 }, draftScope },
  });
  expect(bounded.status()).toBe(200);
  const before = await (await page.request.get(path)).json();

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await canvas.press('Control+a');
  await expect(properties.getByText('2 objets', { exact: true })).toBeVisible();
  await canvas.press('Control+Shift+a');
  await expect(properties.getByText('5 objets', { exact: true })).toBeVisible();
  await canvas.press('Control+a');
  await expect(properties.getByText('2 objets', { exact: true })).toBeVisible();
  const after = await (await page.request.get(path)).json();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});
