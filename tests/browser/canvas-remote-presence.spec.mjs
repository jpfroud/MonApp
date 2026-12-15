import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

test.use({ viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

function observeSceneClears() {
  window.__presenceSceneClears = 0;
  const prototype = CanvasRenderingContext2D.prototype;
  const clear = prototype.clearRect;
  prototype.clearRect = function (...args) {
    if (this.canvas.dataset?.testid === 'board-canvas') window.__presenceSceneClears++;
    return Reflect.apply(clear, this, args);
  };
}

function sampleCursor(surface) {
  return surface.evaluate(canvas => {
    const context = canvas.getContext('2d');
    const ratio = canvas.width / canvas.clientWidth;
    const painted = dx => {
      const x = Math.floor(canvas.width / 2 + dx * ratio);
      const y = Math.floor(canvas.height / 2 + 4 * ratio);
      const { data } = context.getImageData(x + 2, y, Math.ceil(8 * ratio), Math.ceil(8 * ratio));
      return data.some((value, index) => index % 4 === 3 && value >= 128);
    };
    return [painted(-150), painted(100)];
  });
}

async function settledPaint(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test('remote cursor positions update only the cursor layer and keep the participant online', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1100, height: 800 },
    reducedMotion: 'reduce', serviceWorkers: 'block' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    await reader.addInitScript(observeSceneClears);
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Ada'), registerByApi(reader, 'Lou')]);
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Curseurs à caméra fixe',
      objects: [{ id: randomUUID(), type: 'sticky', text: 'Repère', x: -40, y: -70, w: 80, h: 60 }],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, session.name + '=' + session.value);
    await writer.open;
    await writer.next(message => message.type === 'snapshot');

    await reader.goto('/?board=' + board.id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    const roster = count => reader.getByRole('button', { name: `${count} ${count === 1 ? 'participant' : 'participants'} en ligne`, exact: true });
    const main = reader.getByTestId('board-canvas');
    const cursor = reader.locator('canvas.monapp-canvas__surface[aria-hidden="true"]');
    await expect(main).toBeVisible();
    await expect(roster(2)).toBeVisible();

    writer.send({ type: 'presence', x: -150, y: 0 });
    await expect.poll(() => sampleCursor(cursor)).toEqual([true, false]);
    await settledPaint(reader);
    const before = await reader.evaluate(() => ({ sceneClears: window.__presenceSceneClears, commits: window.__presenceBoardCommits }));
    if (process.env.MONAPP_TEST_PRESENCE_COMMITS === '1') expect(before.commits).toBeGreaterThan(0);

    writer.send({ type: 'presence', x: 100, y: 0 });
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    await settledPaint(reader);
    const after = await reader.evaluate(() => ({ sceneClears: window.__presenceSceneClears, commits: window.__presenceBoardCommits }));
    expect(after.sceneClears).toBe(before.sceneClears);
    await expect(roster(2)).toBeVisible();

    writer.send({ type: 'presence', active: false });
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, false]);
    await expect(roster(2)).toBeVisible();

    writer.send({ type: 'presence', x: -150, y: 0, active: true });
    await expect.poll(() => sampleCursor(cursor)).toEqual([true, false]);
    const toggleCursors = async name => {
      await reader.getByRole('button', { name: 'Options du tableau', exact: true }).click();
      const options = await showBoardOptionsGroup(reader, 'Affichage');
      await options.getByRole('button', { name, exact: true }).click();
    };
    await toggleCursors('Masquer les curseurs');
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, false]);
    writer.send({ type: 'presence', x: 100, y: 0, active: true });
    await toggleCursors('Afficher les curseurs');
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    await writer.close();
    writer = undefined;
    await expect(roster(1)).toBeVisible();
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, false]);

    writer = connectBoard(baseURL, board.id, session.name + '=' + session.value);
    await writer.open;
    await writer.next(message => message.type === 'snapshot');
    writer.send({ type: 'presence', x: 100, y: 0, active: true });
    await expect(roster(2)).toBeVisible();
    await expect.poll(() => sampleCursor(cursor)).toEqual([false, true]);
    expect((await page.request.delete(path + '/share?email=' + encodeURIComponent(readerEmail))).status()).toBe(200);
    await expect(reader.getByRole('alert')).toHaveText('Vous n’avez plus accès à ce tableau.');
    await expect(cursor).toHaveCount(0);

    if (process.env.MONAPP_TEST_PRESENCE_COMMITS === '1') {
      expect(after.commits, 'A remote pointer move should not commit BoardEditor').toBe(before.commits);
    }
  } finally {
    try { await writer?.close(); }
    finally { await readerContext.close(); }
  }
});
