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

async function assertDropPosition({ page, browser, baseURL }, type) {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Déplacement local'), registerByApi(reader, 'Lecture distante')]);
    const styling = type === 'sticky' ? { color: '#d52c5a', fontSize: 16 } : { fill: '#d52c5a' };
    const object = { id: randomUUID(), type, text: 'À déplacer', x: -250, y: -50, w: 200, h: 125, ...styling };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Position au relâchement', objects: [object] } });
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
        if (op?.kind === 'update' && op.objectId === object.id && 'x' in op.patch) {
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
    await expect(page.getByRole('button', { name: 'Fermer le volet', exact: true })).toHaveCount(0);
    const canvas = page.getByTestId('board-canvas');
    const readerCanvas = reader.getByTestId('board-canvas');
    const position = async element => (await canvasPixels(element)).map(color);
    await expect.poll(() => position(canvas)).toEqual([true, false]);
    await expect.poll(() => position(readerCanvas)).toEqual([true, false]);

    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    const objectPoint = { x: bounds.x + bounds.width / 2 + before[0], y: bounds.y + bounds.height / 2 + before[1] };
    let from = objectPoint;
    if (type === 'sticky') {
      await page.mouse.click(objectPoint.x, objectPoint.y);
      const handle = page.getByRole('button', { name: 'Déplacer le post-it', exact: true });
      await expect(handle).toBeVisible();
      const knob = await handle.boundingBox();
      from = { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 };
    }
    const to = { x: from.x + after[0] - before[0], y: from.y + after[1] - before[1] };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await expect.poll(() => position(canvas)).toEqual([false, true]);
    // L’autre personne voit le geste en direct, sans que rien ne soit enregistré.
    await expect.poll(() => position(readerCanvas)).toEqual([false, true]);

    // Sample complete canvas paints from pointerup while the server still has the old position.
    await canvas.evaluate((element, points) => {
      const context = element.getContext('2d');
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const screenPoints = points.map(([x, y]) => [Math.floor((element.clientWidth / 2 + x) * ratio),
        Math.floor((element.clientHeight / 2 + y) * ratio)]);
      window.dropFrames = new Promise(resolve => {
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
    const frames = await page.evaluate(() => window.dropFrames);
    expect(frames.map(frame => frame.map(color)), 'position de l’objet à chaque image après relâchement')
      .toEqual(Array.from({ length: 8 }, () => [false, true]));
    await expect.poll(() => patches).toEqual([{ x: 120, y: 0 }]);
    // Le serveur, lui, n’a encore rien reçu.
    const stored = async () => (await (await page.request.get(path)).json()).objects.find(({ id }) => id === object.id);
    expect(await stored()).toMatchObject({ x: object.x, y: object.y });
    // Sans écriture reçue, le geste vu en direct s’efface et la carte revient à sa place chez l’autre personne.
    await expect.poll(() => position(readerCanvas)).toEqual([true, false]);

    transmit();
    await expect(status).toHaveText('En direct');
    await expect.poll(stored).toMatchObject({ x: patches[0].x, y: patches[0].y });
    await expect.poll(() => position(readerCanvas)).toEqual([false, true]);
    await expect.poll(() => position(canvas)).toEqual([false, true]);
  } finally { await readerContext.close(); }
}

test('releasing a canvas card preserves its dragged position until the shared write is confirmed',
  ({ page, browser, baseURL }) => assertDropPosition({ page, browser, baseURL }, 'card'));

test('un post-it glissé depuis sa barre reste en place avant la confirmation du déplacement',
  ({ page, browser, baseURL }) => assertDropPosition({ page, browser, baseURL }, 'sticky'));
