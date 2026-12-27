import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test('la question de fin d’un vote ne répète pas le refus d’un clic précédent', async ({ page }) => {
  await registerByApi(page, 'Anne Vote');
  const headers = { 'X-Canevif-Account': (await (await page.request.get('/api/auth/me')).json()).user.id };
  const objects = [{ id: randomUUID(), type: 'sticky', text: 'Idée', x: -300, y: -80, w: 160, h: 160 }, { id: randomUUID(), type: 'rect', text: 'Titre', x: 100, y: -80, w: 160, h: 160 }];
  const { board: { id } } = await (await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Vote', scene: { objects, textFormats: [] } } })).json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const started = await page.request.post(`/api/boards/${id}/voting`, { headers, data: { action: 'start', id: randomUUID(), name: 'Que garder ?', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null } });
  expect(started.ok(), await started.text()).toBe(true);
  await page.getByRole('button', { name: 'Commencer à voter', exact: true }).click();
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + 180, box.y + box.height / 2);
  const refusal = page.getByText('Cet objet ne fait pas partie du vote.');
  await expect(refusal).toBeVisible();
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Terminer le vote ?', exact: true })).toBeVisible();
  await expect(refusal).toHaveCount(0);
});
