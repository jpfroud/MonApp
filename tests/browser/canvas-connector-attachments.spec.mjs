import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const center = object => ({ x: object.x + object.w / 2, y: object.y + object.h / 2 });
const shape = (text, x, y, w, h, type = 'rect') => ({ id: randomUUID(), type, text, x, y, w, h });

test('reattaches a member connector with a grip or the keyboard and restores the original attachments', async ({ page }) => {
  await registerByApi(page, 'Anne Liaisons');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const start = shape('Départ actuel', -275, -117, 110, 76);
  const finish = shape('Arrivée actuelle', 115, -131, 130, 104);
  const alternativeFinish = shape('Nouvelle arrivée', 130, 56, 114, 100, 'ellipse');
  const alternativeStart = shape('Nouveau départ', -250, 80, 110, 84);
  const invisible = { ...shape('Masque transparent', 130, 56, 114, 100), opacity: 0, layer: 20 };
  const edge = { id: randomUUID(), type: 'connector', fromId: start.id, toId: finish.id,
    x: -220, y: -79, w: 400, h: 0, points: [{ x: 0, y: 0 }, { x: 400, y: 0 }],
    text: 'Circuit de vérification', stroke: '#16706d', strokeWidth: 3, linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Raccordement des liaisons',
    objects: [start, finish, alternativeFinish, alternativeStart, edge, invisible] } });
  expect(imported.status()).toBe(201);
  const boardId = (await imported.json()).board.id;
  const path = `/api/boards/${boardId}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const snapshot = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const confirmedEdge = async () => (await snapshot()).objects.find(object => object.id === edge.id);
  const original = await confirmedEdge();

  await page.addInitScript(routePath => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await fetch(...args);
      if (!response.url || new URL(response.url).pathname !== routePath || !response.ok) return response;
      const read = response.json.bind(response);
      response.json = async () => {
        const payload = await read();
        // Wait for the app to consume the receipt and render its HTTP completion.
        requestAnimationFrame(() => requestAnimationFrame(() => { window.__attachmentHttpRevision = payload.receipt.revision; }));
        return payload;
      };
      return response;
    };
  }, path + '/connector-attachments');
  let view;
  let observedRevision = 0;
  const delayed = new Map();
  await page.routeWebSocket(url => url.pathname === path + '/live', downstream => {
    const upstream = downstream.connectToServer();
    downstream.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'view') view = message.view;
      upstream.send(raw);
    });
    upstream.onMessage(raw => {
      const message = JSON.parse(String(raw));
      const operations = message.type === 'op' ? [message] : message.type === 'ops' ? message.operations : [];
      const forward = () => {
        if (message.type === 'snapshot') observedRevision = Math.max(observedRevision, message.revision);
        for (const { revision } of operations) observedRevision = Math.max(observedRevision, revision);
        downstream.send(raw);
      };
      const changed = operations.find(({ op }) => op.objectId === edge.id);
      const key = changed?.op.patch?.toId === alternativeFinish.id ? 'drag'
        : changed?.op.patch?.fromId === alternativeStart.id ? 'keyboard' : undefined;
      if (key && !delayed.has(key)) {
        delayed.set(key, { release: forward, revision: operations.at(-1).revision });
      } else {
        forward();
      }
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  const canvas = page.getByTestId('board-canvas');
  const coordinates = async (point, screen = false) => {
    const box = await canvas.boundingBox();
    return { x: (screen ? box.x : 0) + box.width / 2 + (point.x - view.x) * view.zoom,
      y: (screen ? box.y : 0) + box.height / 2 + (point.y - view.y) * view.zoom };
  };
  await canvas.click({ position: await coordinates({ x: -25, y: -79 }) });
  const editAttachment = page.getByRole('button', { name: 'Raccorder une extrémité', exact: true });
  await expect(editAttachment).toBeVisible();
  const moveTo = async point => {
    const position = await coordinates(point, true);
    await page.mouse.move(position.x, position.y, { steps: 4 });
  };

  await moveTo(center(finish));
  await expect(canvas).toHaveCSS('cursor', 'grab');
  const revision = (await snapshot()).revision;
  await page.mouse.down();
  await moveTo(center(alternativeFinish));
  await canvas.press('Escape');
  await page.mouse.up();
  expect((await snapshot()).revision).toBe(revision);
  await moveTo(center(finish));
  await page.mouse.down();
  await moveTo(center(alternativeFinish));
  const bands = await Promise.all([[-160, -85, -90, -73], [-160, -61, -90, -12]].map(async ([left, top, right, bottom]) => {
    const start = await coordinates({ x: left, y: top });
    const end = await coordinates({ x: right, y: bottom });
    return { x: start.x, y: start.y, w: end.x - start.x, h: end.y - start.y };
  }));
  const ink = await canvas.evaluateHandle((surface, bands) => {
    const context = surface.getContext('2d');
    const scale = surface.width / surface.getBoundingClientRect().width;
    const sampler = { active: true, frames: [] };
    const close = (byte, value) => Math.abs(byte - value) < 15;
    function frame() {
      if (!sampler.active || sampler.frames.length >= 90) return;
      sampler.frames.push(bands.map(({ x, y, w, h }) => {
        const { data } = context.getImageData(Math.round(x * scale), Math.round(y * scale),
          Math.round(w * scale), Math.round(h * scale));
        for (let i = 0; i < data.length; i += 4) {
          if (close(data[i], 22) && close(data[i + 1], 112) && close(data[i + 2], 109)) return true;
        }
        return false;
      }));
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return sampler;
  }, bands);
  try {
    await expect.poll(() => ink.evaluate(sampler => sampler.frames.at(-1))).toEqual([false, true]);
    await ink.evaluate(sampler => { sampler.frames.length = 0; });
    await page.mouse.up();
    await expect.poll(() => delayed.get('drag')?.revision).not.toBeUndefined();
    await expect.poll(() => page.evaluate(() => window.__attachmentHttpRevision)).toBe(delayed.get('drag').revision);
    expect(observedRevision).toBeLessThan(delayed.get('drag').revision);
    const frames = await ink.evaluate(sampler => sampler.frames);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(([oldPosition, newPosition]) => !oldPosition && newPosition)).toBe(true);
  } finally {
    await ink.evaluate(sampler => { sampler.active = false; });
    await ink.dispose();
    delayed.get('drag')?.release();
  }
  await expect.poll(confirmedEdge).toMatchObject({ ...original, x: expect.any(Number), y: expect.any(Number), w: expect.any(Number),
    h: expect.any(Number), points: expect.any(Array), toId: alternativeFinish.id });

  await editAttachment.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Raccorder une extrémité', exact: true });
  await dialog.getByRole('combobox', { name: 'Extrémité', exact: true }).selectOption('from');
  await dialog.getByRole('combobox', { name: 'Nouvelle forme', exact: true }).selectOption(alternativeStart.id);
  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  await expect(undo).toBeEnabled();
  await dialog.getByRole('button', { name: 'Raccorder', exact: true }).press('Enter');
  try {
    await expect.poll(() => delayed.get('keyboard')?.revision).not.toBeUndefined();
    await expect.poll(() => page.evaluate(() => window.__attachmentHttpRevision)).toBe(delayed.get('keyboard').revision);
    expect(observedRevision).toBeLessThan(delayed.get('keyboard').revision);
    await expect(undo).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true })).toBeDisabled();
  } finally { delayed.get('keyboard')?.release(); }
  await expect(dialog).toHaveCount(0);
  await expect.poll(confirmedEdge).toMatchObject({ fromId: alternativeStart.id, toId: alternativeFinish.id, text: original.text });

  const historyShortcut = async (label, key) => {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeEnabled();
    const revision = (await snapshot()).revision;
    await expect.poll(() => observedRevision).toBeGreaterThanOrEqual(revision);
    await canvas.press(key);
  };
  await historyShortcut('Annuler (Ctrl+Z)', 'Control+z');
  await expect.poll(confirmedEdge).toMatchObject({ fromId: start.id, toId: alternativeFinish.id });
  await historyShortcut('Annuler (Ctrl+Z)', 'Control+z');
  await expect.poll(confirmedEdge).toEqual(original);
  await historyShortcut('Rétablir (Ctrl+Maj+Z)', 'Control+Shift+z');
  await expect.poll(confirmedEdge).toMatchObject({ fromId: start.id, toId: alternativeFinish.id });
});
