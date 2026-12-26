import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, openBoardHistory, registerByApi, writeAs } from './support.mjs';

// Un déplacement confirmé laisse à l’écran l’objet déjà peint : chaque commande doit encore le reconnaître.
test.use({ viewport: { width: 1360, height: 860 } });

const make = (type, x, y) => ({ id: randomUUID(), type, text: 'Repère', x, y, w: 160, h: 100 });

async function movedBoard(page, objects) {
  await registerByApi(page, 'Anne Après');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Après un déplacement', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  const status = page.locator('#connection-status');
  await expect(status).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const { x, y, width, height } = await canvas.boundingBox();
  const screen = point => ({ x: x + width / 2 + point.x, y: y + height / 2 + point.y });
  const drag = async (from, to, during) => {
    const [start, end] = [from, to].map(screen);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    if (during) await page.keyboard.down(during);
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await page.mouse.up();
    if (during) await page.keyboard.up(during);
  };
  const scene = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  await canvas.press('Control+a');
  // Ctrl, tenu pendant le geste, écarte l’accrochage.
  await drag({ x: objects[0].x + 20, y: objects[0].y + 12 }, { x: objects[0].x + 60, y: objects[0].y + 42 }, 'Control');
  const moved = objects.map(object => ({ ...object, x: object.x + 40, y: object.y + 30 }));
  await expect.poll(async () => (await scene()).map(object => [object.x, object.y])).toEqual(moved.map(object => [object.x, object.y]));
  await expect(status).toHaveText('En direct');
  return { board: id, canvas, screen, drag, scene, moved };
}

for (const type of ['rect', 'sticky']) test(`a ${type} that has just moved still turns by its handle`, async ({ page }) => {
  const { canvas, screen, drag, scene, moved: [shape] } = await movedBoard(page, [make(type, -120, -80)]);
  const center = { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
  const handle = { x: shape.x - 18, y: shape.y + shape.h + 18 };
  const over = screen(handle);
  await page.mouse.move(over.x, over.y);
  await expect(canvas).toHaveCSS('cursor', /^url\("data:image\/svg\+xml/);
  const [dx, dy, angle] = [handle.x - center.x, handle.y - center.y, 40 * Math.PI / 180];
  await drag(handle, { x: center.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: center.y + dx * Math.sin(angle) + dy * Math.cos(angle) });
  await expect.poll(async () => Math.abs(((await scene())[0].rotation ?? 0) - 40)).toBeLessThan(1);
});

test('a note that has just moved is still copied with Alt', async ({ page }) => {
  const { drag, scene, moved: [note] } = await movedBoard(page, [make('sticky', -120, -80)]);
  await page.keyboard.down('Alt');
  await drag({ x: note.x + 20, y: note.y + 12 }, { x: note.x + 260, y: note.y + 160 });
  await page.keyboard.up('Alt');
  await expect.poll(async () => (await scene()).length).toBe(2);
  expect((await scene()).find(({ id }) => id === note.id)).toMatchObject({ x: note.x, y: note.y });
});

test('two notes that have just moved can still be surrounded by a new area', async ({ page }) => {
  const { canvas, scene } = await movedBoard(page, [make('sticky', -260, -80), make('sticky', 60, 40)]);
  await canvas.press('Shift+F10');
  await (await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Zone')).press('Enter');
  await expect.poll(async () => {
    const objects = await scene();
    const area = objects.find(({ type }) => type === 'frame');
    return area && objects.filter(({ frameParentId }) => frameParentId === area.id).length;
  }).toBe(2);
});

test('a note that has just moved is emptied at the first key', async ({ page }) => {
  const { canvas, scene, moved: [note] } = await movedBoard(page, [make('sticky', -120, -80)]);
  await canvas.press('Control+Backspace');
  await expect.poll(async () => (await scene())[0].text ?? '').toBe('');
  expect((await scene())[0]).toMatchObject({ x: note.x, y: note.y });
});

test('two notes that have just moved accept the lock of the facilitators', async ({ page }) => {
  const { canvas, scene } = await movedBoard(page, [make('sticky', -260, -80), make('sticky', 60, 40)]);
  await canvas.press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await (await contextCommand(menu, 'Seuls les animateurs peuvent déverrouiller')).press('Enter');
  await expect.poll(async () => (await scene()).map(({ locked }) => Boolean(locked))).toEqual([true, true]);
});

test('two notes that have just moved grow together, in a single change', async ({ page }) => {
  // Des post-it libres changent de taille par une seule demande commune.
  const batches = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    if (String(payload).includes('"stickyResize"')) batches.push(payload);
  }));
  const { drag, scene, moved: [first, second] } = await movedBoard(page, [make('sticky', -260, -80), make('sticky', 60, 40)]);
  const corner = { x: second.x + second.w, y: second.y + second.h };
  await drag({ x: corner.x + 5, y: corner.y + 5 }, { x: corner.x + 101, y: corner.y + 49 });
  await expect.poll(async () => (await scene()).every(({ w, h }) => w > 185 && h > 115)).toBe(true);
  expect((await scene())[0]).toMatchObject({ x: first.x, y: first.y });
  // Firefox annonce parfois l’envoi après que le serveur l’a déjà enregistré.
  await expect.poll(() => batches.length).toBe(1);
});

test('a change without effect does not hold back the next command', async ({ page }) => {
  const { board, canvas, scene } = await movedBoard(page, [{ ...make('sticky', -120, -80), color: '#fff0a4' }]);
  await openBoardHistory(page);
  // La couleur déjà en place est posée de nouveau : le tableau avance d’une révision, l’écran ne change pas.
  const [note] = await scene();
  const revision = await writeAs(page, board, { kind: 'update', objectId: note.id, patch: { color: note.color } });
  await expect(page.getByRole('heading', { name: `Activité · Révision ${revision}`, exact: true })).toBeVisible();
  await canvas.press('Control+Backspace');
  await expect.poll(async () => (await scene())[0].text ?? '').toBe('');
});
