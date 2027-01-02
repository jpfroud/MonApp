// À deux : un objet remis par l’historique ne laisse pas annuler par-dessus ce que l’autre personne vient de faire.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

for (const [name, change, field] of [
  ['déplacés', async (page, [x, y]) => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 150, { steps: 5 }); await page.mouse.up(); }, 'y'],
  ['agrandis', page => page.keyboard.press('Control+Alt+Shift+Equal'), 'w'],
]) test(`deux post-it ${name} par Anne, l’un repris par Bob : l’historique d’Anne ne défait pas le geste de Bob`, async ({ browser, baseURL, page }) => {
  const other = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 }, locale: 'fr-FR' });
  try {
    const bob = await other.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne'), registerByApi(bob, 'Bob')]);
    const [first, second] = [randomUUID(), randomUUID()];
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'À deux', objects: [first, second].map((id, at) => ({ id, type: 'sticky', x: -80.25 + at * 200.3, y: -80.5, w: 160, h: 160, text: `Note ${at}` })) } })).json();
    await grantByApi(page, board.id, email, 'editor');
    const read = async id => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === id);
    await openAtStartView(page, board.id);
    await bob.goto(`/?board=${board.id}`);
    await expect(bob.locator('#connection-status')).toContainText('En direct');
    const box = await page.getByTestId('board-canvas').boundingBox();
    const center = [box.x + box.width / 2, box.y + box.height / 2];
    const start = await read(second);
    await page.mouse.click(...center);
    await page.keyboard.press('Control+a');
    await change(page, center);
    await expect.poll(async () => (await read(second))[field]).not.toBe(start[field]);
    await undoReady(page);
    // Bob reprend la seconde note, au clavier.
    const placed = await read(second);
    const seen = await bob.evaluate(async ({ boardId, objectId, w }) => {
      const url = new URL(`/api/boards/${boardId}/live`, location.href); url.protocol = 'ws:';
      const socket = new WebSocket(url);
      return new Promise((resolve, reject) => {
        const id = crypto.randomUUID();
        setTimeout(() => reject(new Error('Bob n’a pas pu écrire')), 5000);
        socket.addEventListener('message', ({ data }) => {
          const entry = JSON.parse(data);
          if (entry.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: entry.draftScope, op: { id, kind: 'update', objectId, patch: { x: 333.3, y: 222.2, w, h: w } } }));
          if (entry.type === 'error') reject(new Error(entry.code));
          if ((entry.op ?? entry.operations?.[0]?.op)?.id === id) { socket.close(); resolve(true); }
        });
      });
    }, { boardId: board.id, objectId: second, w: placed.w + 44.4 });
    expect(seen).toBe(true);
    const bobs = await read(second);
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    const { x, y, w, h } = await read(first);
    await page.mouse.click(center[0] + x + w / 2, center[1] + y + h / 2);
    await page.keyboard.press('Delete');
    await expect.poll(() => read(first)).toBe(undefined);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await read(first))?.text).toBe('Note 0');
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(1500);
    const { revision: _, updatedAt: __, ...last } = await read(second);
    expect(last).toMatchObject({ x: bobs.x, y: bobs.y, w: bobs.w, h: bobs.h });
  } finally { await other.close(); }
});

test('la copie d’une zone dont un objet dépasse garde tout son contenu après annuler puis rétablir', async ({ page }) => {
  await registerByApi(page, 'Anne Zone');
  const zone = randomUUID();
  const objects = [{ id: zone, type: 'frame', x: -400, y: -300, w: 260, h: 240, text: 'Zone' },
    { id: randomUUID(), type: 'sticky', x: -380, y: -240, w: 80, h: 80, text: 'dedans', frameParentId: zone },
    { id: randomUUID(), type: 'sticky', x: -250, y: -130, w: 80, h: 80, text: 'dépasse', frameParentId: zone }];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Zone qui déborde', objects } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const places = async () => {
    const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return objects.filter(({ type }) => type === 'sticky').map(({ text, x, frameParentId }) => [text, x, objects.find(({ id }) => id === frameParentId)?.x ?? 'dehors']).sort();
  };
  const start = await places();
  await page.mouse.click(box.x + box.width / 2 - 250, box.y + box.height / 2 - 200);
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await places()).length).toBe(4);
  const copied = await places();
  expect(copied.flat()).not.toContain('dehors');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(places).toEqual(start);
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(places).toEqual(copied);
});
