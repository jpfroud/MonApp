import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const fill = [213, 44, 90, 255];
const before = [-150, 45];
const after = [220, 95];
const color = pixels => pixels.every((value, index) => value === fill[index]);

function canvasPixels(canvas) {
  return canvas.evaluate((element, points) => {
    const context = element.getContext('2d');
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    return points.map(([x, y]) => Array.from(context.getImageData(
      Math.floor((element.clientWidth / 2 + x) * ratio), Math.floor((element.clientHeight / 2 + y) * ratio), 1, 1,
    ).data));
  }, [before, after]);
}

test('releasing a canvas card preserves its dragged position until the shared write is confirmed', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Déplacement local'), registerByApi(reader, 'Lecture distante')]);
    const card = { id: randomUUID(), type: 'card', text: 'Ticket à déplacer', fill: '#d52c5a', x: -250, y: -50, w: 200, h: 125 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Position au relâchement', objects: [card] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');

    let transmit;
    const patches = [];
    await page.routeWebSocket(url => url.pathname === path + '/live', route => {
      const server = route.connectToServer();
      route.onMessage(message => {
        const input = JSON.parse(String(message));
        const op = input.type === 'op' ? input.op : undefined;
        if (op?.kind === 'update' && op.objectId === card.id && 'x' in op.patch) {
          patches.push(op.patch);
          transmit = () => server.send(message);
          return;
        }
        server.send(message);
      });
    });
    const entry = '/?board=' + board.id;
    await Promise.all([page.goto(entry), reader.goto(entry)]);
    const status = page.locator('#connection-status');
    await expect(status).toHaveText('En direct');
    await expect(reader.locator('#connection-status')).toHaveText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const readerCanvas = reader.getByTestId('board-canvas');
    const position = async element => (await canvasPixels(element)).map(color);
    await expect.poll(() => position(canvas)).toEqual([true, false]);
    await expect.poll(() => position(readerCanvas)).toEqual([true, false]);

    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    const from = { x: bounds.x + bounds.width / 2 + before[0], y: bounds.y + bounds.height / 2 + before[1] };
    const to = { x: bounds.x + bounds.width / 2 + after[0], y: bounds.y + bounds.height / 2 + after[1] };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await expect.poll(() => position(canvas)).toEqual([false, true]);

    // Sample complete canvas paints from pointerup while the server still has the old position.
    await canvas.evaluate((element, points) => {
      const context = element.getContext('2d');
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const screenPoints = points.map(([x, y]) => [Math.floor((element.clientWidth / 2 + x) * ratio),
        Math.floor((element.clientHeight / 2 + y) * ratio)]);
      window.cardDropFrames = new Promise(resolve => {
        const frames = [];
        element.addEventListener('pointerup', () => {
          const sample = () => {
            frames.push(screenPoints.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data)));
            if (frames.length < 8) requestAnimationFrame(sample);
            else resolve(frames);
          };
          requestAnimationFrame(sample);
        }, { capture: true, once: true });
      });
    }, [before, after]);
    await page.mouse.up();
    const frames = await page.evaluate(() => window.cardDropFrames);
    expect(frames.map(frame => frame.map(color)), 'position du ticket à chaque image après relâchement')
      .toEqual(Array.from({ length: 8 }, () => [false, true]));
    await expect.poll(() => patches).toEqual([{ x: 120, y: 0 }]);
    expect(await position(readerCanvas)).toEqual([true, false]);

    transmit();
    await expect(status).toHaveText('En direct');
    await expect.poll(() => position(readerCanvas)).toEqual([false, true]);
    await expect.poll(() => position(canvas)).toEqual([false, true]);
  } finally { await readerContext.close(); }
});
