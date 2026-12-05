import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

test('Shift keeps free shape proportions around the opposite corner through preview, commit and undo', async ({ page }) => {
  await registerByApi(page, 'Lou Formes proportionnelles');
  const rectangle = { id: randomUUID(), type: 'rect', x: -210, y: -135, w: 160, h: 80, fill: '#e15a31' };
  const ellipse = { id: randomUUID(), type: 'ellipse', x: 70, y: 30, w: 150, h: 90, fill: '#22914b' };
  const inserted = await page.request.post('/api/boards/import', { data: { name: 'Angles fixes', objects: [rectangle, ellipse] } });
  expect(inserted.status()).toBe(201);
  const { board } = await inserted.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const screen = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
  const snapshot = async id => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { objects, revision } = await response.json();
    return { object: objects.find(object => object.id === id), revision };
  };
  const painted = ({ x, y }, color) => canvas.evaluate((surface, point) => {
    const rect = surface.getBoundingClientRect();
    const ratio = surface.width / rect.width;
    const [red, green, blue] = surface.getContext('2d').getImageData(
      Math.round((point.x - rect.left) * ratio), Math.round((point.y - rect.top) * ratio), 1, 1,
    ).data;
    return red === point.color[0] && green === point.color[1] && blue === point.color[2];
  }, { x, y, color });

  const orangeAt = screen(rectangle.x + 185, rectangle.y + 98);
  const rectCenter = screen(rectangle.x + rectangle.w / 2, rectangle.y + rectangle.h / 2);
  await expect.poll(() => painted(rectCenter, [225, 90, 49])).toBe(true);
  await page.mouse.click(rectCenter.x, rectCenter.y);
  const se = screen(rectangle.x + rectangle.w, rectangle.y + rectangle.h);
  const before = await snapshot(rectangle.id);
  await page.keyboard.down('Shift');
  await page.mouse.move(se.x, se.y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  try {
    await page.mouse.move(se.x + 80, se.y, { steps: 4 });
    await expect.poll(() => painted(orangeAt, [225, 90, 49])).toBe(true);
    expect(await snapshot(rectangle.id)).toEqual(before);
  } finally {
    await page.mouse.up();
    await page.keyboard.up('Shift');
  }
  await expect.poll(async () => (await snapshot(rectangle.id)).revision).toBe(before.revision + 1);
  const { object: proportional } = await snapshot(rectangle.id);
  expect(proportional).toMatchObject({ id: rectangle.id, x: rectangle.x, y: rectangle.y });
  expect(proportional.w).toBeCloseTo(224, 0);
  expect(proportional.w / proportional.h).toBeCloseTo(rectangle.w / rectangle.h, 8);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => snapshot(rectangle.id)).toMatchObject({ object: rectangle, revision: before.revision + 2 });
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(() => snapshot(rectangle.id)).toMatchObject({ object: proportional, revision: before.revision + 3 });
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => snapshot(rectangle.id)).toMatchObject({ object: rectangle, revision: before.revision + 4 });

  // The unmodified gesture still follows each axis independently.
  await page.mouse.click(rectCenter.x, rectCenter.y);
  await page.mouse.move(se.x, se.y);
  await page.mouse.down();
  await page.mouse.move(se.x + 80, se.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await snapshot(rectangle.id)).revision).toBe(before.revision + 5);
  const { object: unconstrained } = await snapshot(rectangle.id);
  expect(unconstrained.w).toBeCloseTo(240, 0);
  expect(unconstrained.h).toBeCloseTo(80, 0);

  const ellipseCenter = screen(ellipse.x + ellipse.w / 2, ellipse.y + ellipse.h / 2);
  await page.mouse.click(ellipseCenter.x, ellipseCenter.y);
  const nw = screen(ellipse.x, ellipse.y);
  await page.mouse.move(nw.x, nw.y);
  await page.mouse.down();
  await page.mouse.move(nw.x - 60, nw.y, { steps: 4 });
  const greenAt = screen(ellipse.x + ellipse.w / 2 - 10, ellipse.y - 9);
  expect(await painted(greenAt, [34, 145, 75])).toBe(false);
  await page.keyboard.down('Shift');
  await expect.poll(() => painted(greenAt, [34, 145, 75])).toBe(true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await snapshot(ellipse.id)).toMatchObject({ object: ellipse, revision: before.revision + 5 });

  await page.mouse.click(ellipseCenter.x, ellipseCenter.y);
  await page.mouse.move(nw.x, nw.y);
  await page.mouse.down();
  await page.mouse.move(nw.x - 60, nw.y, { steps: 4 });
  await page.keyboard.down('Shift');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await snapshot(ellipse.id)).revision).toBe(before.revision + 6);
  const { object: resized } = await snapshot(ellipse.id);
  expect(resized.w).toBeGreaterThan(ellipse.w);
  expect(resized.w / resized.h).toBeCloseTo(ellipse.w / ellipse.h, 8);
  expect(resized.x + resized.w).toBeCloseTo(ellipse.x + ellipse.w, 8);
  expect(resized.y + resized.h).toBeCloseTo(ellipse.y + ellipse.h, 8);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect((await snapshot(ellipse.id)).object).toEqual(resized);
});

test('Shift resizes a freeform frame without moving or detaching its note', async ({ page }) => {
  await registerByApi(page, 'Lou Bordure et contenu');
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone témoin', x: -200, y: -120, w: 320, h: 160 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Note attachée', x: -180, y: -105, w: 90, h: 50, frameParentId: frame.id };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Zone libre', objects: [frame, note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const center = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 };
  expect((await page.request.put(path + '/start-view', { data: { ...center, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${board.id}#object=${frame.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  await expect(page.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('320');

  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const x = box.x + (box.width - frame.w) / 2;
  const y = box.y + (box.height - frame.h) / 2;
  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
  async function snapshot() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, zone: objects.find(item => item.id === frame.id), member: objects.find(item => item.id === note.id) };
  }
  const original = await snapshot();
  await page.keyboard.down('Shift');
  await page.mouse.move(x, y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 4 });
  expect(await snapshot()).toEqual(original);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  await expect.poll(async () => (await snapshot()).revision).toBe(original.revision + 1);
  const resized = await snapshot();
  expect(resized.zone.w).toBeCloseTo(256, 0);
  expect(resized.zone.w / resized.zone.h).toBeCloseTo(frame.w / frame.h, 8);
  expect(resized.zone.x + resized.zone.w).toBeCloseTo(frame.x + frame.w, 8);
  expect(resized.zone.y + resized.zone.h).toBeCloseTo(frame.y + frame.h, 8);
  expect(resized.zone.x).toBeGreaterThan(note.x);
  expect(resized.member).toEqual(original.member);
  await undo.click();
  await expect.poll(snapshot).toEqual({ ...original, revision: original.revision + 2 });
  await redo.click();
  await expect.poll(snapshot).toEqual({ ...resized, revision: original.revision + 3 });
});
