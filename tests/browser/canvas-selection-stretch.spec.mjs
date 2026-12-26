import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const make = (type, text, x, y, w, h, extra = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...extra });
const four = extra => ['Un', 'Deux', 'Trois', 'Quatre'].map((text, index) =>
  make('rect', text, -300 + (index % 2) * 140, -200 + Math.floor(index / 2) * 140, 100, 100, { shape: 'rounded-rectangle', fill: '#dbeafe', ...extra }));

async function open(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Étirement', objects } });
  expect(response.status(), await response.text()).toBe(201);
  const { board } = await response.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  return board.id;
}
async function show(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const surface = await canvas.boundingBox();
  return { canvas, at: (x, y) => ({ x: surface.x + surface.width / 2 + x, y: surface.y + surface.height / 2 + y }) };
}
const near = value => Math.round(value * 10) / 10;
async function places(page, board, objects) {
  const saved = new Map((await (await page.request.get(`/api/boards/${board}`)).json()).objects.map(object => [object.id, object]));
  return objects.map(({ id }) => { const { x, y, w, h } = saved.get(id); return [x, y, w, h].map(near); });
}
const boxes = objects => objects.map(({ x, y, w, h }) => [x, y, w, h]);
async function selectAll(page, canvas) {
  await canvas.press('Control+a');
  await expect(page.getByRole('button', { name: /^(?:Filtrer par type|Changer de type)$/u }).first()).toBeVisible();
}
async function pull(page, from, to, cursor, during) {
  await page.mouse.move(from.x, from.y);
  await expect(page.getByTestId('board-canvas')).toHaveCSS('cursor', cursor);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await during?.();
  await page.mouse.up();
}
/** Le bleu de la forme se peint-il à cet endroit de l’écran ? */
const painted = (page, { x, y }) => page.getByTestId('board-canvas').evaluate((canvas, [left, top]) => {
  const box = canvas.getBoundingClientRect(), ratio = canvas.width / box.width;
  const [red, , blue] = canvas.getContext('2d').getImageData(Math.round((left - box.x) * ratio), Math.round((top - box.y) * ratio), 1, 1).data;
  return blue - red > 20;
}, [x, y]);

test('quatre formes s’étirent librement au coin et par un côté, en direct à deux, et reviennent en une annulation', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Étire');
  const shapes = four({ fontSize: 20 });
  const board = await open(page, shapes);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const peer = await context.newPage();
    await grantByApi(page, board, await registerByApi(peer, 'Benoît Étire'), 'viewer');
    const { canvas, at } = await show(page, board);
    const other = await show(peer, board);
    await selectAll(page, canvas);
    // L’ensemble va de (-300, -200) à (-60, 40) : trois fois plus large, deux fois moins haut.
    const wide = [[-300, -200, 300, 50], [120, -200, 300, 50], [-300, -130, 300, 50], [120, -130, 300, 50]];
    await pull(page, at(-55, 45), at(425, -75), 'nwse-resize', async () => {
      await expect.poll(() => painted(peer, other.at(400, -170))).toBe(true);
      await expect.poll(() => painted(peer, other.at(-250, 0))).toBe(false);
      expect(await places(page, board, shapes)).toEqual(boxes(shapes));
    });
    await expect.poll(() => places(page, board, shapes)).toEqual(wide);
    await page.screenshot({ path: test.info().outputPath('formes-etirees.png') });
    await undoReady(page);
    await canvas.press('Control+z');
    await expect.poll(() => places(page, board, shapes)).toEqual(boxes(shapes));

    await pull(page, at(-55, -80), at(185, -60), 'ew-resize');
    await expect.poll(() => places(page, board, shapes)).toEqual([[-300, -200, 200, 100], [-20, -200, 200, 100], [-300, -60, 200, 100], [-20, -60, 200, 100]]);
    const kept = (await (await page.request.get(`/api/boards/${board}`)).json()).objects;
    expect(kept.map(({ fontSize }) => fontSize)).toEqual([20, 20, 20, 20]);
    await undoReady(page);
    await canvas.press('Control+z');
    await expect.poll(() => places(page, board, shapes)).toEqual(boxes(shapes));

    // Maj garde les proportions : la moitié du chemin sur la diagonale.
    await page.keyboard.down('Shift');
    await pull(page, at(-55, 45), at(185, 45), 'nwse-resize');
    await page.keyboard.up('Shift');
    await expect.poll(() => places(page, board, shapes)).toEqual([[-300, -200, 150, 150], [-90, -200, 150, 150], [-300, 10, 150, 150], [-90, 10, 150, 150]]);
  } finally { await context.close(); }
});

test('un post-it dans la sélection garde ses proportions à l’ensemble, sans prise de côté', async ({ page }) => {
  await registerByApi(page, 'Anne Mêlée');
  const objects = [make('sticky', 'Note', -300, -200, 100, 100), make('rect', 'Forme', -160, -200, 100, 100, { shape: 'rectangle' })];
  const board = await open(page, objects);
  const { canvas, at } = await show(page, board);
  await selectAll(page, canvas);
  const side = at(-55, -150);
  await page.mouse.move(side.x, side.y);
  await expect(canvas).not.toHaveCSS('cursor', 'ew-resize');
  await pull(page, at(-55, -95), at(185, 5), 'nwse-resize');
  await expect.poll(async () => {
    const [[, , w, h], [, , width, height]] = await places(page, board, objects);
    return w === h && width === height && w === width && w > 150;
  }).toBe(true);
});

test('un texte tient dans sa largeur étirée, et le lien suit ses deux formes', async ({ page }) => {
  await registerByApi(page, 'Anne Textes');
  const shape = make('rect', 'Forme', -300, -200, 100, 100, { shape: 'rectangle' }), last = make('ellipse', 'Fin', 0, -200, 100, 100);
  const text = make('text', 'Un paragraphe assez long pour tenir sur plusieurs lignes', -300, -60, 200, 100, { fontSize: 20 });
  const link = { ...make('connector', '', -200, -150, 200, 0, { fromId: shape.id, toId: last.id }), text: undefined };
  const board = await open(page, [shape, last, text, link]);
  const { canvas, at } = await show(page, board);
  await selectAll(page, canvas);
  await pull(page, at(105, -80), at(505, -80), 'ew-resize');
  const saved = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects;
  await expect.poll(async () => (await saved()).find(({ id }) => id === text.id).w).toBe(400);
  const after = new Map((await saved()).map(object => [object.id, object]));
  expect(after.get(text.id).fontSize).toBe(20);
  expect(after.get(link.id)).toMatchObject({ fromId: shape.id, toId: last.id });
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(async () => (await saved()).find(({ id }) => id === text.id)).toMatchObject({ w: 200, h: 100 });
});

test('plusieurs formes deviennent des post-it carrés, rectangulaires ou ronds, et un post-it devenu forme garde sa lettre quand on l’étire', async ({ page }) => {
  await registerByApi(page, 'Anne Formats');
  const shapes = four();
  const board = await open(page, shapes);
  const { canvas, at } = await show(page, board);
  const saved = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects;
  const change = async name => {
    await page.getByRole('button', { name: 'Changer de type', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).or(page.getByRole('menuitemradio', { name, exact: true })).click();
  };
  await selectAll(page, canvas);
  for (const [name, look] of [['Post-it rectangulaire', { shape: 'rounded-rectangle', w: 500 / 3, h: 100 }], ['Post-it rond', { shape: 'ellipse', w: 100, h: 100 }],
    ['Post-it carré', { shape: 'rounded-rectangle', w: 100, h: 100 }]]) {
    await change(name);
    await expect.poll(async () => (await saved()).every(({ type, shape, w, h }) => type === 'sticky' && shape === look.shape && near(w) === near(look.w) && near(h) === near(look.h))).toBe(true);
    if (name === 'Post-it rond') await page.screenshot({ path: test.info().outputPath('formes-rondes.png') });
    if (name !== 'Post-it carré') {
      await undoReady(page);
      await canvas.press('Control+z');
      await expect.poll(async () => (await saved()).every(({ type, w }) => type === 'rect' && w === 100)).toBe(true);
    }
  }
  await change('Rectangle');
  await expect.poll(async () => (await saved()).map(({ type, fontSize }) => [type, fontSize])).toEqual(Array.from({ length: 4 }, () => ['rect', 16]));
  const sizes = (await saved()).map(({ fontSize }) => fontSize);
  await pull(page, at(-55, 45), at(425, 45), 'nwse-resize');
  await expect.poll(async () => (await saved()).every(({ w, h }) => near(w) === 300 && near(h) === 100)).toBe(true);
  expect((await saved()).map(({ fontSize }) => fontSize)).toEqual(sizes);
});

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('le doigt étire la sélection par son côté', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Le geste tactile passe par le protocole de Chromium.');
    await registerByApi(page, 'Anne Doigt');
    const shapes = [make('rect', 'Un', -120, -60, 80, 80, { fontSize: 16 }), make('rect', 'Deux', -20, -60, 80, 80, { fontSize: 16 })];
    const board = await open(page, shapes);
    const { canvas, at } = await show(page, board);
    await selectAll(page, canvas);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
    const from = at(70, -20);
    await touch('touchStart', from);
    for (let step = 1; step <= 6; step += 1) await touch('touchMove', { x: from.x + step * 9, y: from.y });
    await touch('touchEnd');
    await expect.poll(async () => (await places(page, board, shapes)).map(([, y, w, h]) => [y, w > 95, h])).toEqual([[-60, true, 80], [-60, true, 80]]);
    await page.screenshot({ path: test.info().outputPath('telephone.png') });
  });
});
