import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
const button = (where, name) => where.getByRole('button', { name, exact: true });

test('matches dimensions using the first selected image', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Dimensions');
  const first = { id: randomUUID(), type: 'image', url: 'data:image/png;base64,' + png,
    imageAlt: 'Image horizontale', x: -380, y: -120, w: 160, h: 80 };
  const second = { ...first, id: randomUUID(), imageAlt: 'Image verticale', x: 130, y: -100, w: 120, h: 180 };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Dimensions de plusieurs images', objects: [first, second] },
  });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
  async function scene() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }
  let view;
  const commands = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const command = JSON.parse(String(payload));
      if (command.type === 'view') view = command.view;
      if (command.type.startsWith('op')) commands.push(command);
    });
  });
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);

  const canvas = page.getByTestId('board-canvas');
  async function pick(object, options = {}) {
    const box = await canvas.boundingBox();
    const position = {
      x: box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
      y: box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom,
    };
    await canvas.click({ position, ...options });
  }
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const resize = async name => {
    await button(bar, 'Redimensionner').click();
    await page.getByRole('menu', { name: 'Redimensionner', exact: true }).getByRole('menuitem', { name }).click();
  };
  const before = await scene();
  const expected = (delta, dimensions) => ({
    revision: before.revision + delta,
    objects: before.objects.map(object => ({ ...object, ...dimensions.get(object.id) })),
  });
  const wide = new Map([[second.id, { w: 160, h: 240 }]]);
  const high = new Map(wide).set(first.id, { w: 480, h: 240 });
  const sizedSecond = { ...second, ...wide.get(second.id) };

  await pick(first);
  await pick(second, { modifiers: ['Shift'] });
  await resize(/^Même largeur.*160/u);
  await expect.poll(scene).toEqual(expected(1, wide));

  await canvas.press('Escape');
  await pick(sizedSecond);
  await pick(first, { modifiers: ['Shift'] });
  await resize(/^Même hauteur.*240/u);
  await expect.poll(scene).toEqual(expected(2, high));

  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(scene).toEqual(expected(3, wide));
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  const after = expected(4, high);
  await expect.poll(scene).toEqual(after);

  await canvas.press('Escape');
  await pick(sizedSecond);
  await pick(first, { modifiers: ['Shift'] });
  await resize(/^Même hauteur.*240/u);
  await expect(page.getByText('Les images ont déjà cette dimension.', { exact: true })).toBeVisible();
  expect(await scene()).toEqual(after);
  expect(commands.map(command => command.type)).toEqual(Array(4).fill('op-batch-image-size'));
  expect(commands.map(command => command.operations.map(operation => operation.objectId))).toEqual([
    [second.id], [first.id], [first.id], [first.id],
  ]);
});
