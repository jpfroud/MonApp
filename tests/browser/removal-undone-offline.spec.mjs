// Une suppression annulée avant d’être partie ne touche à rien : ce qu’une autre personne a écrit entre-temps reste.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, redoReady, registerByApi, slowReceipts, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

for (const [name, count] of [['un post-it', 1], ['deux post-it ensemble', 2]]) for (const answered of [false, true]) {
  test(`${name}, supprimé puis remis pendant une coupure${answered ? ', la demande déjà reçue par le serveur' : ''} : le texte de l’autre personne reste`, async ({ page, browser, baseURL }) => {
    const live = await slowReceipts(page);
    await registerByApi(page, 'Anne Coupure');
    const notes = Array.from({ length: count }, (_, at) => ({ id: randomUUID(), type: 'sticky', x: -180 + at * 200, y: -80, w: 160, h: 160, text: `Note ${at + 1}`, color: '#fff1a5' }));
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Coupure', objects: notes } })).json();
    const other = await browser.newContext({ baseURL });
    try {
      const bruno = await other.newPage();
      await grantByApi(page, board.id, await registerByApi(bruno, 'Bruno Direct'), 'editor');
      await openAtStartView(page, board.id);
      await bruno.goto('/');
      const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ id, text, x }) => ({ id, text, x })).sort((a, b) => a.x - b.x);
      const box = await page.getByTestId('board-canvas').boundingBox();
      await page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2);
      if (count > 1) await page.keyboard.press('Control+a');
      if (answered) live.hold();
      else await live.down();
      await page.keyboard.press('Delete');
      if (answered) {
        // Écrite par le serveur, mais la réponse n’arrive jamais : la suppression a eu lieu, et l’annuler la remet vraiment.
        await expect.poll(read).toEqual([]);
        await live.down();
      }
      await undoReady(page);
      await page.keyboard.press('Control+z');
      if (!answered) {
        await writeAs(bruno, board.id, { kind: 'update', objectId: notes[0].id, patch: { text: 'Note 1, complétée par Bruno', x: -181 }, expectedText: 'Note 1' });
      }
      live.resume();
      live.up();
      await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
      const expected = notes.map(({ text, x }, at) => !answered && !at ? { text: 'Note 1, complétée par Bruno', x: -181 } : { text, x });
      const shown = async () => (await read()).map(({ text, x }) => ({ text, x }));
      await expect.poll(shown, { timeout: 15_000 }).toEqual(expected);
      await page.waitForTimeout(1000);
      expect(await shown()).toEqual(expected);
      await redoReady(page);
      await page.keyboard.press('Control+Shift+z');
      if (answered) await expect.poll(shown).toEqual([]);
      else {
        // Rétablir la suppression effacerait maintenant ce que Bruno a écrit : ce post-it reste, et l’autre, que personne n’a touché, part.
        await expect(page.getByText(count > 1 ? /Un objet changé ou supprimé depuis par une autre personne reste tel quel/u : /Une autre personne a changé cet objet depuis/u)).toBeVisible();
        await expect.poll(shown).toEqual(expected.slice(0, 1));
      }
    } finally { await other.close(); }
  });
}

test('la suppression annulée ici, mais déjà envoyée par un autre onglet, rend l’objet au retour', async ({ page, context }) => {
  const live = await slowReceipts(page);
  await registerByApi(page, 'Anne Onglets');
  const note = { id: randomUUID(), type: 'sticky', x: -180, y: -80, w: 160, h: 160, text: 'Une seule note', color: '#fff1a5' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Deux onglets', objects: [note] } })).json();
  await openAtStartView(page, board.id);
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text }) => text);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2);
  await live.down();
  await page.keyboard.press('Delete');
  await undoReady(page);
  await page.waitForTimeout(500);
  const second = await context.newPage();
  await second.goto(`/?board=${board.id}`);
  await expect.poll(read, { timeout: 15_000 }).toEqual([]);
  await second.close();
  await page.bringToFront();
  await page.keyboard.press('Control+z');
  live.up();
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  await expect.poll(read, { timeout: 15_000 }).toEqual(['Une seule note']);
});

test('supprimé, remis, puis supprimé de nouveau pendant la même coupure : l’objet ne revient pas', async ({ page }) => {
  const live = await slowReceipts(page);
  await registerByApi(page, 'Anne Décidée');
  const note = { id: randomUUID(), type: 'sticky', x: -180, y: -80, w: 160, h: 160, text: 'À retirer', color: '#fff1a5' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Coupure', objects: [note] } })).json();
  await openAtStartView(page, board.id);
  const count = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.length;
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 - 100, box.y + box.height / 2);
  await live.down();
  await page.keyboard.press('Delete');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  live.up();
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  await expect.poll(count, { timeout: 15_000 }).toBe(0);
  await page.waitForTimeout(1500);
  expect(await count()).toBe(0);
});
