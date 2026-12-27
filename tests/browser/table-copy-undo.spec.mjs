// Un tableau de cellules dupliqué, modifié, puis tout annulé : la copie s’en va, seule ou avec d’autres.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 } });
const changes = {
  'déplacée': page => page.keyboard.press('Shift+ArrowDown'),
  'au texte agrandi': async page => {
    await page.getByRole('button', { name: 'Taille du texte', exact: true }).or(page.getByRole('button', { name: 'Augmenter la taille du texte', exact: true })).first().click();
  },
  'écrite': async (page, [x, y]) => {
    await page.mouse.dblclick(x, y);
    await page.keyboard.insertText('écrit');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  },
};
for (const [name, change] of Object.entries(changes)) test(`tableau dupliqué puis copie ${name} : tout s’annule, puis se refait`, async ({ page }) => {
  await registerByApi(page, 'Anne Tableau');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Copies', objects: [
    { id: randomUUID(), type: 'table', x: -400.3, y: -100.2, w: 330, h: 180, text: JSON.stringify([['a', 'b'], ['c', '']]) }] } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const tables = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ x, y, w, h, text, fontSize = 15 }) => JSON.stringify([x, y, w, h, text, fontSize])).sort();
  const start = await tables();
  await page.mouse.click(box.x + box.width / 2 - 300, box.y + box.height / 2);
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await tables()).length).toBe(2);
  const copied = await tables();
  await undoReady(page);
  await page.waitForTimeout(500);
  await change(page, [box.x + box.width / 2 + 200, box.y + box.height / 2 + 30]);
  await expect.poll(tables).not.toEqual(copied);
  const changed = await tables();
  for (const expected of [copied, start]) { await undoReady(page); await page.keyboard.press('Control+z'); await expect.poll(tables).toEqual(expected); }
  for (const expected of [copied, changed]) { await redoReady(page); await page.keyboard.press('Control+Shift+z'); await expect.poll(tables).toEqual(expected); }
});
