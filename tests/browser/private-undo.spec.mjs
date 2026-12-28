// Pendant le mode privé, « Annuler » défait le dernier geste, privé ou commun, et une série part d’un coup.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, openAtStartView, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });

async function open(page) {
  await registerByApi(page, 'Anne Privée');
  await withoutGuides(page);
  await acknowledgePrivateMode(page.context());
  const shared = { id: randomUUID(), type: 'sticky', x: 100, y: 0, w: 160, h: 160, text: 'Commun', color: '#fff1a5' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Privé', objects: [shared] } })).json();
  const path = `/api/boards/${board.id}/private-workshop`;
  await openAtStartView(page, board.id);
  expect((await page.request.post(path, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).status()).toBe(200);
  await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const notes = async () => (await (await page.request.get(path)).json()).notes.map(({ text }) => text);
  const common = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text }) => text);
  const undo = async () => { await undoReady(page); await page.keyboard.press('Control+z'); };
  const redo = async () => { await redoReady(page); await page.keyboard.press('Control+Shift+z'); };
  const series = async lines => {
    await page.getByRole('button', { name: 'Plus d’outils', exact: true }).click();
    await page.getByRole('button', { name: /^Post-it en série/u }).click();
    const dialog = page.getByRole('dialog', { name: 'Ajouter des post-it en série', exact: true });
    await dialog.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill(lines.join('\n'));
    await dialog.getByRole('button', { name: 'Créer les post-it', exact: true }).click();
    await expect.poll(async () => (await notes()).length).toBe(lines.length);
  };
  return { at, notes, common, undo, redo, series };
}

test('une série privée s’annule et se rétablit d’un seul geste', async ({ page }) => {
  const f = await open(page);
  const lines = Array.from({ length: 12 }, (_, index) => `Idée ${index}`);
  await f.series(lines);
  await f.undo();
  await expect.poll(f.notes).toEqual([]);
  await f.redo();
  await expect.poll(async () => (await f.notes()).toSorted()).toEqual(lines.toSorted());
  await f.undo();
  await expect.poll(f.notes).toEqual([]);
});

test('le dernier geste se défait le premier, qu’il soit commun ou privé', async ({ page }) => {
  const f = await open(page);
  await f.series(['Secret']);
  await page.keyboard.press('Escape');
  await page.mouse.click(...f.at(180, 80));
  await page.keyboard.press('Delete');
  await expect.poll(f.common).toEqual([]);
  await f.undo();
  await expect.poll(f.common).toEqual(['Commun']);
  expect(await f.notes()).toEqual(['Secret']);
  await f.undo();
  await expect.poll(f.notes).toEqual([]);
  // Dans l’ordre inverse.
  await f.redo();
  await expect.poll(f.notes).toEqual(['Secret']);
  expect(await f.common()).toEqual(['Commun']);
  await f.redo();
  await expect.poll(f.common).toEqual([]);
});

test('deux « Annuler » à la suite : la suppression commune, puis la note privée d’avant', async ({ page }) => {
  const f = await open(page);
  await page.mouse.click(...f.at(180, 80));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await f.series(['Secret']);
  await page.keyboard.press('Escape');
  await page.mouse.click(...f.at(180, 80));
  await page.keyboard.press('Delete');
  await expect.poll(f.common).toEqual([]);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(f.common).toEqual(['Commun']);
  await expect.poll(f.notes).toEqual([]);
});
