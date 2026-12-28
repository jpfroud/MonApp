// Pendant le mode privé, « Annuler » défait le dernier geste, privé ou commun, et une série part d’un coup.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, openAtStartView, redoReady, registerByApi, slowReceipts, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });

async function open(page, two = false) {
  const link = await slowReceipts(page);
  await registerByApi(page, 'Anne Privée');
  await withoutGuides(page);
  await acknowledgePrivateMode(page.context());
  const [shared, second] = ['Commun', 'Second'].map((text, index) => ({ id: randomUUID(), type: 'sticky', x: 100 + index * 200, y: 0, w: 160, h: 160, text, color: '#fff1a5' }));
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Privé', objects: two ? [shared, second] : [shared] } })).json();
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
  return { id: board.id, link, at, notes, common, undo, redo, series };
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

test('réponses lentes : un lot commun encore en route se défait avant la note privée, puis la note avant le geste plus ancien', async ({ page }) => {
  const f = await open(page, true);
  const both = async () => { await page.mouse.click(...f.at(180, 80)); await page.keyboard.down('Shift'); await page.mouse.click(...f.at(380, 80)); await page.keyboard.up('Shift'); };
  await both();
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Escape');
  await f.series(['Secret']);
  await page.keyboard.press('Escape');
  await both();
  f.link.hold();
  await page.keyboard.press('Delete');
  // Avant la réponse du serveur : la suppression, puis la note, sans toucher au déplacement d’avant.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  f.link.resume();
  await expect.poll(async () => (await f.common()).sort()).toEqual(['Commun', 'Second']);
  await expect.poll(f.notes).toEqual([]);
  await page.waitForTimeout(1200);
  const { objects } = await (await page.request.get(`/api/boards/${f.id}`)).json();
  expect(objects.every(({ y }) => y < 0)).toBe(true);
});
