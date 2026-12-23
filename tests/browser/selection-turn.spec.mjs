import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, openAtStartView, register, undoReady } from './support.mjs';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function board(page, objects) {
  await register(page, 'Tour');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Tour', objects } });
  expect(response.status()).toBe(201);
  const { board: { id } } = await response.json();
  await openAtStartView(page, id);
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  return { at, read: async wanted => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === wanted) };
}

/** Prend l’extérieur du coin bas droit d’un cadre centré sur l’origine et tourne autour d’elle. */
async function turn(page, at, { w, h }, degrees, shift = false) {
  const from = { x: w / 2 + 12, y: h / 2 + 12 };
  const angle = degrees * Math.PI / 180;
  await page.mouse.move(...at(from.x, from.y));
  await page.mouse.down();
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.move(...at(from.x * Math.cos(angle) - from.y * Math.sin(angle), from.x * Math.sin(angle) + from.y * Math.cos(angle)), { steps: 12 });
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
}

test('a triangle and an image turn by a corner, snap with Shift and undo', async ({ page }) => {
  const triangle = { id: randomUUID(), type: 'rect', shape: 'triangle', x: -80, y: -60, w: 160, h: 120, fill: '#ffd166' };
  const image = { id: randomUUID(), type: 'image', url: pixel, x: 300, y: -50, w: 100, h: 100 };
  const { at, read } = await board(page, [triangle, image]);
  await page.mouse.click(...at(0, 20));
  await turn(page, at, triangle, 90);
  await expect.poll(async () => (await read(triangle.id)).rotation).toBeCloseTo(90, 0);
  expect((await read(triangle.id)).turned).toBe(true);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(triangle.id)).turned).toBeUndefined();
  await turn(page, at, triangle, 50, true);
  await expect.poll(async () => (await read(triangle.id)).rotation).toBe(45);

  await page.mouse.click(...at(350, 0), { button: 'right' });
  await chooseContextCommand(page.getByRole('menu').first(), 'Rotation de l’image');
  const dialog = page.getByRole('dialog', { name: 'Rotation de l’image' });
  await dialog.getByLabel('Angle en degrés').fill('-30');
  await dialog.getByRole('button', { name: 'Appliquer' }).click();
  await expect.poll(async () => (await read(image.id)).rotation).toBe(-30);
});

test('a group of strokes and shapes turns as one drawing', async ({ page }) => {
  const groupId = randomUUID();
  const stroke = { id: randomUUID(), type: 'pen', x: -150, y: -100, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], strokeWidth: 8, groupId };
  const note = { id: randomUUID(), type: 'sticky', x: -50, y: -20, w: 100, h: 120, text: 'Note', groupId };
  const { at, read } = await board(page, [stroke, note]);
  await page.mouse.click(...at(0, 40));
  // Le cadre compte l’épaisseur du trait.
  await turn(page, at, { w: 304, h: 204 }, 90, true);
  await expect.poll(async () => (await read(note.id)).rotation).toBe(90);
  const turned = await read(stroke.id);
  expect(turned.w).toBeLessThan(1);
  expect(turned.h).toBeCloseTo(300, 0);
  expect(turned.x).toBeGreaterThan(80);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(stroke.id)).w).toBeCloseTo(300, 0);
  expect((await read(note.id)).turned).toBeUndefined();
});

test('turned shapes join a group, keep their angle', async ({ page }) => {
  const square = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -200, y: -50, w: 100, h: 100, rotation: 30, rotationActive: true };
  const star = { id: randomUUID(), type: 'rect', shape: 'star', x: 60, y: -50, w: 100, h: 100, rotation: -45, turned: true };
  const link = { id: randomUUID(), type: 'connector', x: -100, y: 0, w: 160, h: 0, points: [{ x: 0, y: 0 }, { x: 160, y: 0 }],
    fromId: square.id, toId: star.id, lineAnchors: 'outline' };
  const { at, read } = await board(page, [square, star, link]);
  await page.mouse.click(...at(-150, 0));
  await page.keyboard.down('Shift');
  await page.mouse.click(...at(110, 0));
  await page.keyboard.up('Shift');
  await page.keyboard.press('Control+g');
  await expect.poll(async () => (await read(square.id)).groupId).toBeTruthy();
  expect(await read(square.id)).toMatchObject({ rotation: 30, turned: true, groupId: (await read(star.id)).groupId });
  expect((await read(square.id)).rotationActive).toBeUndefined();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(square.id)).groupId ?? null).toBeNull();
  expect(await read(square.id)).toMatchObject({ rotation: 30, turned: true });
});

test('a group turns in one message, by the mouse and by the finger grip', async ({ page }) => {
  const sent = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.operations?.some(({ patch }) => patch?.points || patch?.turned)) sent.push([message.type, message.operations.length]);
    if (message.type === 'op' && message.op?.kind === 'update') sent.push(['op', 1]);
  }));
  const groupId = randomUUID();
  const strokes = [-60, 0, 60].map(y => ({ id: randomUUID(), type: 'pen', x: -150, y, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], strokeWidth: 8, groupId }));
  const { at, read } = await board(page, strokes);
  await page.mouse.click(...at(0, 0));
  await turn(page, at, { w: 308, h: 128 }, 90, true);
  await expect.poll(async () => (await read(strokes[0].id)).h).toBeCloseTo(300, 0);
  await expect.poll(() => sent).toEqual([['op-batch', 3]]);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await read(strokes[0].id)).h).toBeCloseTo(0, 0);
  // Le navigateur peut signaler un message envoyé après la réponse du serveur.
  await expect.poll(() => sent).toEqual([['op-batch', 3], ['op-batch', 3]]);

  await page.getByTestId('board-canvas').evaluate(surface => {
    Object.defineProperty(surface, 'setPointerCapture', { configurable: true, value: () => {} });
    window.finger = (name, x, y) => surface.dispatchEvent(new PointerEvent(name, { bubbles: true, cancelable: true, pointerType: 'touch',
      pointerId: 41, isPrimary: true, button: name === 'pointermove' ? -1 : 0, buttons: name === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
  });
  const finger = (name, x, y) => page.evaluate(values => { window.finger(...values); }, [name, ...at(x, y)]);
  // La poignée au doigt est à 18 px du coin bas gauche ; un quart de tour l’amène au-dessus de lui.
  const grip = { x: -154 - 18, y: 64 + 18 };
  await finger('pointerdown', grip.x, grip.y);
  for (const degrees of [20, 45, 70, 90]) {
    const angle = degrees * Math.PI / 180;
    await finger('pointermove', grip.x * Math.cos(angle) - grip.y * Math.sin(angle), grip.x * Math.sin(angle) + grip.y * Math.cos(angle));
  }
  await finger('pointerup', -grip.y, grip.x);
  await expect.poll(async () => (await read(strokes[2].id)).h).toBeCloseTo(300, 0);
  expect((await read(strokes[2].id)).x).toBeCloseTo(-60, 0);
  await expect.poll(() => sent).toEqual([['op-batch', 3], ['op-batch', 3], ['op-batch', 3]]);
});
