import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const dimensions = view => view.getByTestId('shape-dimensions');
const label = 'Afficher les dimensions des formes';
/** Réglage rangé dans Options du tableau, Affichage : l’active ou l’éteint, puis referme le menu. */
async function toggle(view, pressed, key) {
  const choice = button(await showBoardOptionsGroup(view, 'Affichage'), label);
  await expect(choice).toHaveAttribute('aria-pressed', String(!pressed));
  await choice.press(key);
  if (!await view.locator('#board-options-panel').isVisible()) await showBoardOptionsGroup(view, 'Affichage');
  await expect(choice).toHaveAttribute('aria-pressed', String(pressed));
  while (await view.locator('#board-options-panel').isVisible()) await view.keyboard.press('Escape');
}

test('shape dimensions follow drawing and resizing without changing collaborative state before commit', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, address] = await Promise.all([registerByApi(page, 'Lou Diagrammes'), registerByApi(reader, 'Camille Lecture')]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const locked = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -226, y: -118, w: 80, h: 64, locked: true };
    const made = await page.request.post('/api/boards/import', { data: { name: 'Mesures de dessin', objects: [locked] } });
    expect(made.status()).toBe(201);
    const { board } = await made.json();
    const path = '/api/boards/' + board.id;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, address, 'viewer');
    await Promise.all([page, reader].map(view => view.goto('/?board=' + board.id)));
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await expect(page.locator('.zoom-percent')).toHaveText('100%');

    const snapshot = async () => {
      const response = await reader.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const canvas = page.getByTestId('board-canvas');
    const before = await snapshot();
    const screen = async (x, y, zoom = 1) => {
      const bounds = await canvas.boundingBox();
      return { x: bounds.x + bounds.width / 2 + x * zoom, y: bounds.y + bounds.height / 2 + y * zoom };
    };
    const startDrag = async (start, delta) => {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + delta.x, start.y + delta.y, { steps: 6 });
    };
    const readSize = async () => {
      await expect(dimensions(page)).toBeVisible();
      const [w, h] = (await dimensions(page).innerText()).split(' × ').map(value => Number(value.replace(',', '.')));
      return { w, h };
    };

    await expect(dimensions(page)).toHaveCount(0);
    await expect(button(await showBoardOptionsGroup(reader, 'Affichage'), label)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await toggle(page, true, 'Enter');
    await expect(dimensions(page)).toBeHidden();

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Affichage');
    await button(page, 'Apparence du tableau').click();
    const appearance = page.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
    await appearance.getByRole('checkbox', { name: 'Aligner les gestes sur la grille', exact: true }).check();
    await button(appearance, 'Fermer').click();
    // Le panneau pose une forme toute faite ; c’est l’outil armé par sa touche qui la dessine.
    await armTool(page, 'r');

    await startDrag(await screen(-58, -45), { x: 161, y: 93 });
    await expect(dimensions(page)).toHaveText('144 × 96');
    const drawn = await readSize();
    expect(drawn.w).toBeGreaterThan(30);
    expect(drawn.h).toBeGreaterThan(30);
    expect(await snapshot()).toEqual(before);
    await expect(dimensions(reader)).toHaveCount(0);
    await page.mouse.up();
    await expect(dimensions(page)).toBeHidden();
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 1);
    const created = (await snapshot()).objects.find(object => object.id !== locked.id);
    expect(created).toMatchObject({ type: 'rect' });
    expect(created.w).toBeCloseTo(drawn.w, 1);
    expect(created.h).toBeCloseTo(drawn.h, 1);

    await button(page, 'Augmenter le zoom').click();
    await expect(page.locator('.zoom-percent')).toHaveText('120%');
    const resizeHandle = await screen(created.x + created.w, created.y + created.h, 1.2);
    await startDrag(resizeHandle, { x: 52, y: 39 });
    // The label follows the canvas render. Wait for the final snapped dimensions before releasing the pointer.
    await expect(dimensions(page)).toHaveText('192 × 120');
    const resized = await readSize();
    expect(resized.w).toBeGreaterThan(drawn.w);
    expect(resized.h).toBeGreaterThan(drawn.h);
    expect((await snapshot()).revision).toBe(before.revision + 1);
    await page.mouse.up();
    await expect(dimensions(page)).toBeHidden();
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 2);
    const state = await snapshot();
    const changed = state.objects.find(object => object.id === created.id);
    expect(changed.w).toBeCloseTo(resized.w, 1);
    expect(changed.h).toBeCloseTo(resized.h, 1);

    await startDrag(await screen(changed.x + changed.w, changed.y + changed.h, 1.2), { x: 52, y: 34 });
    await expect(dimensions(page)).toBeVisible();
    await canvas.press('Escape');
    await expect(dimensions(page)).toBeHidden();
    await page.mouse.up();
    expect(await snapshot()).toEqual(state);

    const lockedCenter = await screen(locked.x + locked.w / 2, locked.y + locked.h / 2, 1.2);
    await page.mouse.click(lockedCenter.x, lockedCenter.y);
    await startDrag(await screen(locked.x + locked.w, locked.y + locked.h, 1.2), { x: 24, y: 24 });
    await expect(dimensions(page)).toBeHidden();
    await page.mouse.up();
    expect(await snapshot()).toEqual(state);
    await expect(dimensions(reader)).toHaveCount(0);

    await toggle(page, false, 'Space');
    await expect(dimensions(page)).toHaveCount(0);
  } finally { await context.close(); }
});

test('une forme de la palette affiche aussi ses dimensions pendant son redimensionnement', async ({ page }) => {
  await registerByApi(page, 'Sacha Parallélogramme');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const form = { id: randomUUID(), type: 'rect', shape: 'parallelogram', x: -72, y: -48, w: 144, h: 96 };
  const made = await page.request.post('/api/boards/import', { data: { name: 'Mesures d’une forme', objects: [form] } });
  expect(made.status()).toBe(201);
  const { board } = await made.json();
  const path = '/api/boards/' + board.id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => (await (await page.request.get(path)).json()).objects[0];
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  await toggle(page, true, 'Enter');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.click(middle.x, middle.y);
  await page.mouse.move(middle.x + 72, middle.y + 48);
  await page.mouse.down();
  await page.mouse.move(middle.x + 112, middle.y + 78, { steps: 6 });
  await expect(dimensions(page)).toHaveText('184 × 126');
  expect(await read()).toMatchObject(form);
  await page.mouse.up();
  await expect(dimensions(page)).toBeHidden();
  await expect.poll(read).toMatchObject({ ...form, w: 184, h: 126 });
});

test('drawing dimensions and persisted rectangles use the same raw threshold with grid snapping', async ({ page }) => {
  await registerByApi(page, 'Noa Grille');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const created = await page.request.post('/api/boards', { data: { name: 'Mesures sur grille' } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const path = '/api/boards/' + board.id;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const snapshot = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const initial = await snapshot();
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');

  await toggle(page, true, 'Enter');
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Affichage');
  await button(page, 'Apparence du tableau').click();
  const appearance = page.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
  await appearance.getByRole('checkbox', { name: 'Aligner les gestes sur la grille', exact: true }).check();
  await button(appearance, 'Fermer').click();

  const canvas = page.getByTestId('board-canvas');
  const startDrag = async (x, y, dx) => {
    await armTool(page, 'r');
    const bounds = await canvas.boundingBox();
    const screenX = bounds.x + bounds.width / 2 + x;
    const screenY = bounds.y + bounds.height / 2 + y;
    await page.mouse.move(screenX, screenY);
    await page.mouse.down();
    await page.mouse.move(screenX + dx, screenY);
  };

  // At 100%, a two-pixel move crosses the midpoint of a 24-unit grid cell.
  await startDrag(11, -96, 2);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(dimensions(page)).toBeHidden();
  await page.mouse.up();
  await expect.poll(async () => (await snapshot()).revision).toBe(initial.revision + 1);
  const click = (await snapshot()).objects.find(object => object.type === 'rect');
  expect(click).toMatchObject({ x: 0, y: -96, w: 180, h: 106 });

  // A six-pixel drag entirely on one side of a midpoint snaps both ends to the same point.
  await startDrag(-46, 96, 6);
  await expect(dimensions(page)).toBeVisible();
  await expect(dimensions(page)).toHaveText('8 × 8');
  expect((await snapshot()).revision).toBe(initial.revision + 1);
  await page.mouse.up();
  await expect(dimensions(page)).toBeHidden();
  await expect.poll(async () => (await snapshot()).revision).toBe(initial.revision + 2);
  expect((await snapshot()).objects.find(object => object.type === 'rect' && object.id !== click.id))
    .toMatchObject({ x: -48, y: 96, w: 8, h: 8 });
});
