// Un post-it déposé à une place fractionnaire, comme en donne tout zoom autre que 100 %, ne fige jamais la page.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

test('le menu d’un post-it à une place fractionnaire s’ouvre, et la page continue', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 840 });
  await registerByApi(page, 'Anne Zoom');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Fractions', objects: [
    { id: randomUUID(), type: 'sticky', x: -100.7125321742965, y: -80, w: 160, h: 160, text: 'Ici' }] } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 20, box.y + box.height / 2, { button: 'right', noWaitAfter: true });
  await expect(page.getByRole('menuitem', { name: 'Ajouter à', exact: true })).toBeVisible();
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
});
