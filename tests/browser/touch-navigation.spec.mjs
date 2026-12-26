import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { freeAreaCenter, register } from './support.mjs';

function observeBoard(page) {
  const views = [];
  const operations = [];
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.endsWith('/live')) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') views.push(message.view);
      if (message.type === 'op' || message.type === 'op-batch') operations.push(message);
    });
  });
  return { views, operations };
}

async function openBoard(page, id) {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const observed = observeBoard(page);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const zoom = page.locator('.zoom-percent');
  await expect(zoom).toHaveText('100%');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  // La page annonce d’abord la vue d’un canevas vide, puis celle du contenu, centré dans la surface libre.
  const free = await freeAreaCenter(page);
  await expect.poll(() => observed.views.at(-1)?.x).toBeCloseTo(free.width / 2 - free.x, 0);
  await expect.poll(() => observed.views.at(-1)?.y).toBeCloseTo(free.height / 2 - free.y, 0);
  return { canvas, box, zoom, ...observed };
}

async function createBoard(page) {
  await register(page, 'Lina Navigation');
  const note = { id: randomUUID(), type: 'rect', x: -70, y: -50, w: 140, h: 100, text: 'Repère tactile' };
  const response = await page.request.post('/api/boards/import', { data: { name: 'Navigation tactile', objects: [note] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const path = `/api/boards/${board.id}`;
  async function snapshot() {
    const result = await page.request.get(path);
    expect(result.ok()).toBe(true);
    return result.json();
  }
  return { id: board.id, path, note, snapshot };
}

async function chromiumTouch(page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return {
    start: (...touchPoints) => client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints }),
    move: (...touchPoints) => client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints }),
    end: () => client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    cancel: () => client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }),
  };
}

function touchesAround(box) {
  const center = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) - 44 };
  return (dx = 0, dy = 0, span = 140) => [
    { id: 1, x: center.x + dx - span / 2, y: center.y + dy },
    { id: 2, x: center.x + dx + span / 2, y: center.y + dy },
  ];
}

test('real two-finger touch pans and pinches a reader’s board around the moving midpoint', async ({ page, browser, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Native multi-touch is injected via the Chromium DevTools Protocol.');
  const fixture = await createBoard(page);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Noa Lecture');
    const share = await page.request.post(`${fixture.path}/share`, { data: { email, role: 'viewer' } });
    expect(share.ok()).toBe(true);
    const { box, views, operations, zoom } = await openBoard(reader, fixture.id);
    await expect.poll(() => views.at(-1)?.zoom).toBe(1);
    const initial = views.at(-1);
    const pageScale = await reader.evaluate(() => visualViewport.scale);
    const touch = await chromiumTouch(reader);
    const points = touchesAround(box);
    const [first, second] = points();
    await touch.start(first, second);
    await touch.move(...points(62, 28));
    await expect.poll(() => views.at(-1)?.x).toBeCloseTo(initial.x - 62, 0);
    expect(views.at(-1).y).toBeCloseTo(initial.y - 28, 0);
    await expect(zoom).toHaveText('100%');

    const [nextFirst, nextSecond] = points(82, 41, 210);
    await touch.move(nextFirst, nextSecond);
    await touch.end();
    await expect(zoom).toHaveText('150%');
    await expect.poll(() => views.at(-1)?.zoom).toBeCloseTo(1.5, 3);
    const final = views.at(-1);
    const canvasCenterX = box.x + box.width / 2;
    const canvasCenterY = box.y + box.height / 2;
    const worldBefore = { x: initial.x + ((first.x + second.x) / 2 - canvasCenterX) / initial.zoom,
      y: initial.y + (first.y - canvasCenterY) / initial.zoom };
    expect(final.x + ((nextFirst.x + nextSecond.x) / 2 - canvasCenterX) / final.zoom).toBeCloseTo(worldBefore.x, 0);
    expect(final.y + (nextFirst.y - canvasCenterY) / final.zoom).toBeCloseTo(worldBefore.y, 0);
    expect(await reader.evaluate(() => visualViewport.scale)).toBe(pageScale);
    expect(operations).toEqual([]);
    expect((await fixture.snapshot()).revision).toBe(0);
  } finally { await context.close(); }
});

test('a real second finger abandons a provisional stroke and the next single touch still draws', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native multi-touch is injected via the Chromium DevTools Protocol.');
  const fixture = await createBoard(page);
  const { canvas, box, zoom, operations } = await openBoard(page, fixture.id);
  await canvas.press('p');
  await expect(page.getByRole('toolbar', { name: 'Outils de dessin', exact: true }).getByRole('button', { name: 'Crayon', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const touch = await chromiumTouch(page);
  const points = touchesAround(box);
  const [first, second] = points();
  const moved = { ...first, x: first.x + 28, y: first.y + 10 };
  await touch.start(first);
  await touch.move(moved);
  await touch.start(moved, second);
  await touch.move({ ...moved, x: moved.x - 60 }, { ...second, x: second.x + 65 });
  await touch.cancel();
  await expect(zoom).not.toHaveText('100%');
  expect(operations).toEqual([]);
  expect((await fixture.snapshot()).objects).toEqual([fixture.note]);

  await touch.start(first);
  await touch.move(moved);
  await touch.end();
  await expect.poll(async () => (await fixture.snapshot()).revision).toBe(1);
  const strokes = (await fixture.snapshot()).objects.filter(object => object.type === 'pen');
  expect(strokes).toHaveLength(1);
  expect(strokes[0].points.length).toBeGreaterThan(1);
});

test('losing touch capture rebases the pair and the last finger cannot resume a cancelled tool', async ({ page }) => {
  const fixture = await createBoard(page);
  const { canvas, box, zoom, views, operations } = await openBoard(page, fixture.id);
  await canvas.press('p');
  await expect(page.getByRole('toolbar', { name: 'Outils de dessin', exact: true }).getByRole('button', { name: 'Crayon', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => views.at(-1)?.zoom).toBe(1);
  const initial = views.at(-1);
  // Synthetic pointers exercise the same React handlers across the engines without a device simulator.
  await canvas.evaluate(surface => {
    const captures = new Set();
    surface.setPointerCapture = id => captures.add(id);
    surface.hasPointerCapture = id => captures.has(id);
    surface.releasePointerCapture = id => captures.delete(id);
    surface.addEventListener('lostpointercapture', event => captures.delete(event.pointerId), { once: true });
  });
  const event = (type, point) => canvas.evaluate((surface, { type, point }) => {
    surface.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: point.id, pointerType: 'touch', clientX: point.x, clientY: point.y,
      button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: point.id === 1,
    }));
  }, { type, point });
  const points = touchesAround(box);
  let [first, second] = points();
  await event('pointerdown', first);
  await event('pointerdown', second);
  [first, second] = points(0, 0, 280);
  await event('pointermove', first);
  await event('pointermove', second);
  await expect(zoom).toHaveText('200%');
  await expect.poll(() => views.at(-1)?.zoom).toBe(2);

  const third = { ...second, id: 3, x: second.x + 70, y: second.y };
  await event('pointerdown', third);
  await event('lostpointercapture', first);
  await expect(zoom).toHaveText('200%');
  await event('pointermove', { ...third, x: third.x + 35 });
  await expect(zoom).toHaveText('300%');
  await expect.poll(() => views.at(-1)?.zoom).toBe(3);
  const moved = views.at(-1);
  expect(moved.x).not.toBe(initial.x);

  await event('pointercancel', second);
  await event('pointermove', { ...third, x: third.x + 75 });
  await event('pointerup', third);
  await expect(zoom).toHaveText('300%');
  expect(views.at(-1)).toEqual(moved);
  expect(operations).toEqual([]);
  expect((await fixture.snapshot()).revision).toBe(0);

  await canvas.evaluate(surface => {
    delete surface.setPointerCapture;
    delete surface.hasPointerCapture;
    delete surface.releasePointerCapture;
  });
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 50, first.y + 30);
  await page.mouse.up();
  await expect.poll(async () => (await fixture.snapshot()).revision).toBe(1);
});
