import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { rotateShapePoint } from '../../server/shape-rotation.mjs';
import { contextCommand, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('draws and erases on a rotated sticky with explicit confirmation and cancellation', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Croquis direct');
  const source = { id: randomUUID(), type: 'sticky', text: '', x: 65, y: -86, w: 240, h: 164,
    color: '#f4d284', textColor: '#3e332e', fontWeight: 'bold', rotation: 35, rotationActive: true };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Croquis sur la note', objects: [source] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = '/api/boards/' + board.id;
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);

  let view;
  let boardSocket;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    boardSocket = socket;
    view = undefined;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (socket === boardSocket && frame.type === 'view') view = frame.view;
    });
  });
  async function scene() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, objects };
  }
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  const initial = await scene();
  expect(initial.objects).toEqual([source]);
  const canvas = page.getByTestId('board-canvas');
  const tools = page.getByRole('group', { name: 'Outils du croquis sur le post-it', exact: true });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });

  async function position(x, y) {
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const world = rotateShapePoint(source, { x: source.x + x * source.w / 1000, y: source.y + y * source.h / 1000 });
    return { x: box.x + box.width / 2 + (world.x - view.x) * view.zoom,
      y: box.y + box.height / 2 + (world.y - view.y) * view.zoom };
  }

  async function openSketch(command = 'Modifier le croquis') {
    // Fermer le croquis ramène la vue d’avant : viser la note une fois la page revenue.
    await expect.poll(() => view).toMatchObject(startView);
    const center = await position(500, 500);
    await page.mouse.click(center.x, center.y, { button: 'right' });
    const action = await contextCommand(menu, command);
    await expect(action).toBeVisible();
    await action.click();
    await expect(tools).toBeVisible();
    await expect(button(tools, 'Crayon')).toHaveAttribute('aria-pressed', 'true');
    const cancel = button(tools, 'Annuler le croquis');
    await expect(cancel).toBeVisible();
    await expect.poll(() => cancel.evaluate(element => {
      const box = element.getBoundingClientRect();
      const y = box.top + box.height / 2;
      return [box.left + 5, box.right - 5].every(x => element.contains(document.elementFromPoint(x, y)));
    })).toBe(true);
    // La note vient au milieu de l’espace laissé libre à droite du bandeau d’outils.
    const [area, dock] = await Promise.all([canvas.boundingBox(), page.locator('.board-toolbar').boundingBox()]);
    const shift = (dock.x + dock.width - area.x) / 2;
    await expect.poll(() => view.x + shift / view.zoom).toBeCloseTo(source.x + source.w / 2, 0);
    await expect.poll(() => view?.zoom).toBeGreaterThan(1);
  }

  async function draw(from, to) {
    const start = await position(...from);
    const end = await position(...to);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 10 });
    await page.mouse.up();
  }

  async function hasInk(x, y) {
    const point = await position(x, y);
    const box = await canvas.boundingBox();
    return canvas.evaluate((surface, at) => {
      const ratio = surface.width / surface.getBoundingClientRect().width;
      const pixels = surface.getContext('2d').getImageData(
        Math.round((at.x - 3) * ratio), Math.round((at.y - 3) * ratio), Math.ceil(6 * ratio), Math.ceil(6 * ratio),
      ).data;
      for (let index = 0; index < pixels.length; index += 4) {
        if (Math.abs(pixels[index] - 35) <= 8 && Math.abs(pixels[index + 1] - 71) <= 8
          && Math.abs(pixels[index + 2] - 90) <= 8) return true;
      }
      return false;
    }, { x: point.x - box.x, y: point.y - box.y });
  }

  // Le texte ajusté remplit la note et passe devant le trait : les traits suivent les marges.
  await openSketch('Passer au croquis');
  await draw([200, 90], [720, 90]);
  await expect.poll(() => hasInk(460, 90)).toBe(true);
  await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
  expect(await scene()).toEqual(initial);
  if (testInfo.project.name === 'chromium') {
    await page.screenshot({ path: testInfo.outputPath('croquis-sur-post-it.png'), animations: 'disabled', caret: 'hide' });
  }

  const outside = await canvas.boundingBox();
  await page.mouse.click(outside.x + 110, outside.y + outside.height * 0.64);
  await expect(tools).toHaveCount(0);
  await expect.poll(async () => (await scene()).revision).toBe(initial.revision + 1);
  const { objects: [drawnNote] } = await scene();
  const { stickySketch: sketch, ...visibleNote } = drawnNote;
  expect(visibleNote).toEqual(source);
  expect(sketch).toHaveLength(1);
  expect(sketch[0].length).toBeGreaterThan(2);
  for (const [actual, expected] of [[sketch[0][0], [200, 90]], [sketch[0].at(-1), [720, 90]]]) {
    expect(Math.abs(actual[0] - expected[0])).toBeLessThan(12);
    expect(Math.abs(actual[1] - expected[1])).toBeLessThan(12);
  }

  await openSketch();
  await button(tools, 'Gomme').click();
  const strokeCenter = await position(460, 90);
  await page.mouse.click(strokeCenter.x, strokeCenter.y);
  await expect.poll(() => hasInk(460, 90)).toBe(false);
  await button(tools, 'Terminer le croquis').click();
  await expect(tools).toHaveCount(0);
  await expect.poll(scene).toEqual({ revision: initial.revision + 2, objects: [source] });
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await expect(undo).toBeEnabled();
  await undo.click();
  const restored = { revision: initial.revision + 3, objects: [drawnNote] };
  await expect.poll(scene).toEqual(restored);

  await openSketch();
  await draw([200, 930], [720, 930]);
  await expect.poll(() => hasInk(460, 930)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(tools).toHaveCount(0);
  await expect.poll(() => hasInk(460, 930)).toBe(false);
  expect(await scene()).toEqual(restored);
  view = undefined;
  await page.reload();
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  expect(await scene()).toEqual(restored);

  await openSketch();
  await draw([200, 930], [720, 930]);
  await expect.poll(() => hasInk(460, 930)).toBe(true);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(path)).json();
  const lockPath = path + '/object-lock/' + source.id;
  const accountPin = { 'X-Canevif-Account': user.id };
  const lock = await page.request.get(lockPath, { headers: accountPin });
  expect(lock.status()).toBe(200);
  const { generation, token } = await lock.json();
  const changed = await page.request.put(lockPath, { headers: accountPin,
    data: { operationId: randomUUID(), draftScope, expectedGeneration: generation, expectedToken: token, mode: 'facilitator' },
  });
  expect(changed.status()).toBe(200);
  await expect(tools).toHaveCount(0);
  await expect.poll(() => hasInk(460, 930)).toBe(false);
  await expect.poll(scene).toEqual({ revision: restored.revision + 1, objects: [{ ...drawnNote, locked: true }] });
});
