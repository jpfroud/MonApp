// Annuler et rétablir ne touchent que ce que l’on a fait soi-même : ce qu’une autre personne a changé depuis reste, et la page le dit.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, redoReady, registerByApi, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const note = (x, fields) => ({ id: randomUUID(), type: 'sticky', x, y: -80, w: 160, h: 160, text: 'Note', color: '#fff1a5', ...fields });
const said = page => page.getByText(/Une autre personne a (?:changé cet objet depuis|verrouillé cet objet)/u);

async function pair({ page, browser, baseURL }, objects) {
  await registerByApi(page, 'Anne Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'À deux', objects } })).json();
  const context = await browser.newContext({ baseURL });
  const bruno = await context.newPage();
  await grantByApi(page, board.id, await registerByApi(bruno, 'Bruno Écrit'), 'editor');
  await openAtStartView(page, board.id);
  await bruno.goto('/');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  /** Bruno écrit, et la page d’Anne l’a reçu. */
  const write = async body => {
    await writeAs(bruno, board.id, body);
    await page.waitForTimeout(300);
  };
  return { read, write, at: (x, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y], close: () => context.close(),
    undo: async () => { await undoReady(page); await page.keyboard.press('Control+z'); }, redo: async () => { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}

for (const [name, make] of [
  ['dupliqué', async (page, f) => { await page.mouse.click(...f.at(-300)); await page.keyboard.press('Control+d'); }],
  ['copié et collé', async (page, f) => { await page.mouse.click(...f.at(-300)); await page.keyboard.press('Control+c'); await page.mouse.move(...f.at(300, 200)); await page.keyboard.press('Control+v'); }],
  ['tiré avec Alt', async (page, f) => {
    await page.keyboard.down('Alt'); await page.mouse.move(...f.at(-300)); await page.mouse.down(); await page.mouse.move(...f.at(200, 100), { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Alt');
  }],
]) test(`un post-it ${name}, puis écrit par quelqu’un d’autre, ne disparaît pas quand on annule`, async ({ page, browser, baseURL }) => {
  const first = note(-380);
  const f = await pair({ page, browser, baseURL }, [first]);
  try {
    await make(page, f);
    await expect.poll(async () => (await f.read()).length).toBe(2);
    const copy = (await f.read()).find(({ id }) => id !== first.id);
    await f.write({ kind: 'update', objectId: copy.id, patch: { text: 'Écrit par Bruno' }, expectedText: 'Note' });
    await f.undo();
    await expect(said(page)).toBeVisible();
    await page.waitForTimeout(400);
    expect((await f.read()).map(({ text }) => text).sort()).toEqual(['Note', 'Écrit par Bruno'].sort());
  } finally { await f.close(); }
});

test('annuler un déplacement ne reprend pas l’objet qu’une autre personne a déplacé ou verrouillé depuis', async ({ page, browser, baseURL }) => {
  const [moved, locked] = [note(-380), note(100)];
  const f = await pair({ page, browser, baseURL }, [moved, locked]);
  const place = async id => { const { x, y } = (await f.read()).find(object => object.id === id); return [Math.round(x), Math.round(y)]; };
  try {
    for (const [target, change, kept] of [[moved, { x: -100, y: 200 }, [-100, 200]], [locked, { locked: true }]]) {
      const from = target.x + 80;
      await page.mouse.move(...f.at(from));
      await page.mouse.down();
      await page.mouse.move(...f.at(from + 60, 80), { steps: 5 });
      await page.mouse.up();
      await expect.poll(() => place(target.id)).not.toEqual([target.x, target.y]);
      const dropped = await place(target.id);
      await f.write({ kind: 'update', objectId: target.id, patch: change });
      await f.undo();
      await expect(said(page)).toBeVisible();
      await page.waitForTimeout(300);
      expect(await place(target.id)).toEqual(kept ?? dropped);
      await page.keyboard.press('Escape');
      await expect(said(page)).toHaveCount(0, { timeout: 10_000 });
    }
    // Déverrouillé, l’objet peut reprendre sa place.
    await f.write({ kind: 'update', objectId: locked.id, patch: { locked: false } });
    await f.undo();
    await expect.poll(() => place(locked.id)).toEqual([locked.x, locked.y]);
  } finally { await f.close(); }
});

test('ce qu’une autre personne change ailleurs, ou sur un autre réglage, n’empêche pas d’annuler ni de rétablir', async ({ page, browser, baseURL }) => {
  const [mine, other] = [note(-380), note(100)];
  const f = await pair({ page, browser, baseURL }, [mine, other]);
  const place = async () => { const { x, y } = (await f.read()).find(({ id }) => id === mine.id); return [Math.round(x), Math.round(y)]; };
  try {
    await page.mouse.move(...f.at(-300));
    await page.mouse.down();
    await page.mouse.move(...f.at(-240, 80), { steps: 5 });
    await page.mouse.up();
    await expect.poll(place).not.toEqual([mine.x, mine.y]);
    const dropped = await place();
    await f.write({ kind: 'update', objectId: other.id, patch: { x: 300 } });
    await f.write({ kind: 'update', objectId: mine.id, patch: { text: 'Complétée' }, expectedText: 'Note' });
    await f.undo();
    await expect.poll(place).toEqual([mine.x, mine.y]);
    await f.redo();
    await expect.poll(place).toEqual(dropped);
    expect((await f.read()).find(({ id }) => id === mine.id).text).toBe('Complétée');
    await expect(said(page)).toHaveCount(0);
  } finally { await f.close(); }
});

test('une suppression annulée, puis complétée par quelqu’un d’autre, ne se rétablit plus', async ({ page, browser, baseURL }) => {
  const target = note(-380);
  const f = await pair({ page, browser, baseURL }, [target]);
  const texts = async () => (await f.read()).map(({ text }) => text);
  try {
    await page.mouse.click(...f.at(-300));
    await page.keyboard.press('Delete');
    await expect.poll(texts).toEqual([]);
    await f.undo();
    await expect.poll(texts).toEqual(['Note']);
    await f.write({ kind: 'update', objectId: target.id, patch: { text: 'Repris par Bruno' }, expectedText: 'Note' });
    await f.redo();
    await expect(said(page)).toBeVisible();
    await page.waitForTimeout(300);
    expect(await texts()).toEqual(['Repris par Bruno']);
  } finally { await f.close(); }
});

test('annuler une création garde l’objet si une autre personne n’en a changé que la mise en forme', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, []);
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 } });
  try {
    await page.mouse.dblclick(...f.at(0));
    await expect.poll(async () => (await f.read()).length).toBe(1);
    await page.keyboard.type('Titre');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await f.read())[0].text).toBe('Titre');
    const { board } = await (await page.request.get(`/api/boards/${new URL(page.url()).searchParams.get('board')}`)).json();
    const third = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(third, 'Chloé Gras'), 'editor');
    await openAtStartView(third, board.id, undefined, page);
    await third.mouse.dblclick(...f.at(0));
    await third.keyboard.press('Control+a');
    await third.keyboard.press('Control+b');
    await third.keyboard.press('Escape');
    await page.waitForTimeout(1500);
    await f.undo();
    await page.waitForTimeout(600);
    await f.undo().catch(() => {});
    await page.waitForTimeout(600);
    expect((await f.read()).map(({ text }) => text)).toEqual(['Titre']);
  } finally { await context.close(); await f.close(); }
});
