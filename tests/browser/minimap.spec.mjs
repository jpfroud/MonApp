import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const map = page => page.getByRole('group', { name: 'Mini-carte du tableau', exact: true });
const toggle = page => page.getByRole('button', { name: 'Vue d’ensemble', exact: true });
const note = (x, y, color) => ({ id: randomUUID(), type: 'sticky', text: 'Note', x, y, w: 160, h: 160, color });
const yellow = '#fff1a8', pink = '#ffb3c1', green = '#9fe0b5', frame = '#2f66e8';

/** Centre et nombre des pixels d’une couleur sur la carte, à un léger mélange près. */
const spot = (page, color, tolerance = 14) => map(page).locator('canvas').evaluate((canvas, { color, tolerance }) => {
  const wanted = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16));
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let count = 0, x = 0, y = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (wanted.some((value, channel) => Math.abs(data[index + channel] - value) > tolerance)) continue;
    count++;
    x += (index / 4) % width;
    y += Math.floor(index / 4 / width);
  }
  return count ? { count, x: x / count / width, y: y / count / height } : { count };
}, { color, tolerance });

async function openBoard(page, objects, viewport = { width: 1440, height: 900 }) {
  await page.setViewportSize(viewport);
  await registerByApi(page, 'Camille Carte');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableau à parcourir', objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await toggle(page).click();
  await expect(map(page)).toBeVisible();
  return board.id;
}

test.use({ reducedMotion: 'reduce', locale: 'fr-FR' });

test('the map shows each object in its colour at its place and follows what is added', async ({ page }) => {
  await openBoard(page, [note(-500, 0, yellow), note(500, -300, pink)]);
  await expect.poll(async () => (await spot(page, yellow)).count).toBeGreaterThan(20);
  const [left, right] = [await spot(page, yellow), await spot(page, pink)];
  expect(right.count).toBeGreaterThan(20);
  expect(left.x).toBeLessThan(right.x);
  expect(left.y).toBeGreaterThan(right.y);
  expect((await spot(page, green)).count).toBe(0);

  // Un objet posé par une autre connexion arrive sur la carte ouverte.
  const id = new URL(page.url()).searchParams.get('board');
  await page.evaluate(async ({ id, object }) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${id}/live`);
    const op = { id: crypto.randomUUID(), kind: 'create', object };
    await new Promise((resolve, reject) => {
      socket.addEventListener('error', reject);
      socket.addEventListener('message', ({ data }) => {
        const entry = JSON.parse(data);
        if (entry.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: entry.draftScope, op }));
        if (entry.type === 'error') reject(new Error(data));
        if ((entry.type === 'ops' ? entry.operations : [entry]).some(item => item.op?.id === op.id)) resolve();
      });
    });
    socket.close();
  }, { id, object: note(0, 500, green) });
  await expect.poll(async () => (await spot(page, green)).count).toBeGreaterThan(8);
  const added = await spot(page, green);
  expect(added.y).toBeGreaterThan((await spot(page, yellow)).y);
});

test('dragging the frame of the map moves the view without changing the zoom', async ({ page }) => {
  await openBoard(page, [note(-1500, -800, yellow), note(1500, 800, pink)]);
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Control+Alt+0');
  const zoom = page.locator('.zoom-percent');
  await expect(zoom).toHaveText('100%');
  await expect.poll(async () => (await spot(page, frame, 40)).count).toBeGreaterThan(40);
  const before = await spot(page, frame, 40);
  const box = await map(page).boundingBox();
  const start = { x: box.x + 3 + before.x * (box.width - 6), y: box.y + 3 + before.y * (box.height - 6) };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 20, { steps: 6 });
  await page.mouse.up();
  // Cinq pixels près, sur les deux axes.
  await expect.poll(async () => {
    const after = await spot(page, frame, 40);
    return [Math.abs((after.x - before.x) * (box.width - 6) - 40) < 5, Math.abs((after.y - before.y) * (box.height - 6) - 20) < 5];
  }).toEqual([true, true]);
  await expect(zoom).toHaveText('100%');
});

test('an empty board, a lone note and a very distant one stay readable on the map', async ({ page }) => {
  await openBoard(page, [note(0, 0, yellow), note(60_000, 24_000, pink)]);
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBeGreaterThan(3);
  const [near, far] = [await spot(page, yellow, 30), await spot(page, pink, 30)];
  expect(near.count).toBeGreaterThan(3);
  expect(near.x).toBeLessThan(0.2);
  expect(far.x).toBeGreaterThan(0.8);

  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await spot(page, pink, 30)).count).toBe(0);
  expect((await spot(page, yellow, 30)).count).toBe(0);
  // Le cadre de la vue reste là, seul.
  expect((await spot(page, frame, 40)).count).toBeGreaterThan(40);
});

test('the map shows the edges of a bounded board', async ({ page }) => {
  const id = await openBoard(page, [note(0, 0, yellow)]);
  const corner = () => map(page).locator('canvas').evaluate(canvas => [...canvas.getContext('2d').getImageData(canvas.width / 2, 2, 1, 1).data].join());
  await expect.poll(async () => (await spot(page, yellow)).count).toBeGreaterThan(20);
  const open = await corner();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
  const bounded = await page.request.patch(`/api/boards/${id}/appearance/canvas-bounds`, {
    headers: { 'X-MonApp-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 12000, height: 3000 }, draftScope },
  });
  expect(bounded.status()).toBe(200);
  await expect.poll(corner).not.toBe(open);
});
