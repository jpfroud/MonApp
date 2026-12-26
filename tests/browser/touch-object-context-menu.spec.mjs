import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const viewport = { width: 390, height: 844 };
test.use({ viewport, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const trigger = page => button(page, 'Plus d’actions pour la sélection');
const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const action = (page, name) => menu(page).getByRole('menuitem', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });

async function fixture(page, notesOnly = false) {
  await registerByApi(page, 'Anne Actions tactiles');
  const shape = { id: randomUUID(), x: -124, y: -143, w: 156, h: 95,
    ...(notesOnly ? { type: 'sticky', text: 'Première idée' } : { type: 'rect', shape: 'rectangle', text: 'Repère à dupliquer' }) };
  const text = { id: randomUUID(), x: -38, y: 55, w: 144, h: 86,
    ...(notesOnly ? { type: 'sticky', text: 'Deuxième idée' } : { type: 'text', text: 'Repère à lire' }) };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Actions tactiles de recette', objects: [shape, text] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const startView = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(startView.status()).toBe(200);
  return { boardId: board.id, shape, text };
}

async function snapshot(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function openBoard(page, boardId) {
  const views = [];
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') views.push(frame.view);
      if (frame.type === 'op' || frame.type.startsWith('op-')) writes.push(frame.type);
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
  expect(await page.evaluate(() => innerWidth)).toBe(viewport.width);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible();
  return { canvas, writes };
}

async function tapObject(canvas, object) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  await canvas.evaluate(node => {
    node.addEventListener('pointerdown', event => { node.dataset.testPointerType = event.pointerType; }, { once: true });
  });
  await canvas.tap({ position: { x: Math.round(box.width / 2 + object.x + object.w / 2),
    y: Math.round(box.height / 2 + object.y + object.h / 2) } });
  await expect(canvas).toHaveAttribute('data-test-pointer-type', 'touch');
}

async function openProperties(page) {
  const open = button(page.locator('.show-panel'), 'Rechercher');
  if (await open.isVisible()) await open.tap();
  await showObjectProperties(page);
}

async function expectSelected(page, object) {
  await openProperties(page);
  await expect(properties(page).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
  await button(properties(page), 'Fermer le volet').tap();
}

async function expectMenuWithin(page, bounds) {
  await expect(menu(page)).toBeVisible();
  const box = await menu(page).boundingBox();
  expect(box).toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(bounds.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(bounds.height);
}

async function openSelectionMenu(page, bounds = viewport) {
  await expect(trigger(page)).toBeVisible();
  const hitArea = await trigger(page).boundingBox();
  expect(hitArea?.width).toBeGreaterThanOrEqual(44);
  expect(hitArea?.height).toBeGreaterThanOrEqual(44);
  await trigger(page).tap();
  await expectMenuWithin(page, bounds);
}

async function dismissToTrigger(page) {
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(trigger(page)).toBeFocused();
}

test('a touch selection opens compact editing actions and duplicates only the selected object', async ({ page }) => {
  const { boardId, shape, text } = await fixture(page);
  const { canvas, writes } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  await tapObject(canvas, shape);
  await expectSelected(page, shape);
  await openSelectionMenu(page);
  await expect(action(page, 'Dupliquer')).toBeEnabled();
  await dismissToTrigger(page);
  expect(writes).toEqual([]);
  expect(await snapshot(page, boardId)).toEqual(before);

  await openSelectionMenu(page);
  await action(page, 'Dupliquer').tap();
  await expect(menu(page)).toHaveCount(0);
  await expect.poll(async () => (await snapshot(page, boardId)).objects.length).toBe(3);
  const after = await snapshot(page, boardId);
  expect(after.revision).toBe(before.revision + 1);
  const copies = after.objects.filter(object => object.id !== shape.id && object.id !== text.id);
  expect(copies).toMatchObject([{ type: shape.type, text: shape.text, w: shape.w, h: shape.h }]);
  expect(after.objects.filter(object => object.id === shape.id || object.id === text.id)).toEqual(before.objects);
});

test('a touch reader opens contextual properties without acquiring editing actions', async ({ page, browser, baseURL }) => {
  const { boardId, text } = await fixture(page);
  const readerContext = await browser.newContext({ baseURL, viewport, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await readerContext.newPage();
    const email = await registerByApi(reader, 'Alex Lecture tactile');
    await grantByApi(page, boardId, email, 'viewer');
    const { canvas, writes } = await openBoard(reader, boardId);
    await expect(reader.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(button(reader, 'Post-it (N)')).toHaveCount(0);
    const before = await snapshot(reader, boardId);
    await tapObject(canvas, text);
    await expectSelected(reader, text);
    await openSelectionMenu(reader);
    await expect(await contextCommand(menu(reader), 'Propriétés')).toBeEnabled();
    for (const name of ['Dupliquer', 'Supprimer', 'Couper', 'Coller ici', 'Mettre au premier plan', 'Lien associé', 'Ajouter un commentaire']) {
      await expect(await contextCommand(menu(reader), name)).toHaveCount(0);
    }
    // Le premier Échap referme le sous-menu, le second le menu.
    await reader.keyboard.press('Escape');
    await dismissToTrigger(reader);
    await openSelectionMenu(reader);
    // Au doigt, le premier toucher ouvre le sous-menu et le second choisit.
    await action(reader, 'Informations').tap();
    await action(reader, 'Propriétés').tap();
    await expect(menu(reader)).toHaveCount(0);
    const selected = properties(reader).getByRole('textbox', { name: 'Texte', exact: true });
    await expect(selected).toHaveValue(text.text);
    await expect(selected).toHaveAttribute('readonly', '');
    expect(await snapshot(reader, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await readerContext.close(); }
});

test('a remote removal closes the touch menu and restores canvas focus', async ({ page, browser, baseURL }) => {
  const { boardId, shape } = await fixture(page);
  const { canvas: ownerCanvas } = await openBoard(page, boardId);
  const readerContext = await browser.newContext({ baseURL, viewport, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await readerContext.newPage();
    const email = await registerByApi(reader, 'Camille Sélection distante');
    await grantByApi(page, boardId, email, 'viewer');
    const { canvas, writes } = await openBoard(reader, boardId);
    await tapObject(canvas, shape);
    await openSelectionMenu(reader);
    await expect(action(reader, 'Choisir plusieurs')).toBeFocused();

    const bounds = await ownerCanvas.boundingBox();
    expect(bounds).toBeTruthy();
    await ownerCanvas.click({ position: { x: bounds.width / 2 + shape.x + shape.w / 2, y: bounds.height / 2 + shape.y + shape.h / 2 } });
    await ownerCanvas.press('Delete');
    await expect.poll(async () => (await snapshot(page, boardId)).objects.some(object => object.id === shape.id)).toBe(false);
    await expect(menu(reader)).toHaveCount(0);
    await expect(trigger(reader)).toHaveCount(0);
    await expect(canvas).toBeFocused();
    expect(writes).toEqual([]);
  } finally { await readerContext.close(); }
});

for (const selection of ['a shape and free text', 'two sticky notes']) {
test(`a touch marquee duplicates ${selection} after a compact menu closes on viewport resize`, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Cette recette injecte un glisser tactile natif via le protocole DevTools de Chromium.');
  const { boardId, shape, text } = await fixture(page, selection === 'two sticky notes');
  const { canvas, writes } = await openBoard(page, boardId);
  const before = await snapshot(page, boardId);
  // Sur un téléphone, un doigt déplace la vue : la sélection au rectangle se fait sur une tablette.
  const tablet = { width: 1024, height: 768 };
  await page.setViewportSize(tablet);
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const point = (x, y) => ({ id: 1, x: Math.round(box.x + box.width / 2 + x), y: Math.round(box.y + box.height / 2 + y) });
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [point(-152, -176)]);
    await send('touchMove', [point(-78, -88)]);
    await send('touchMove', [point(32, 32)]);
    await send('touchMove', [point(133, 165)]);
    await send('touchEnd', []);
    expect(writes).toEqual([]);
    expect(await snapshot(page, boardId)).toEqual(before);

    await openSelectionMenu(page, tablet);
    await expect(action(page, 'Dupliquer')).toBeEnabled();
    await expect(menu(page).locator('[role="menuitem"]:focus')).toHaveCount(1);
    const wide = { width: 844, height: 390 };
    await page.setViewportSize(wide);
    await expect(menu(page)).toHaveCount(0);
    await expect(trigger(page)).toBeVisible();
    await expect(trigger(page)).toBeFocused();
    expect(writes).toEqual([]);
    expect(await snapshot(page, boardId)).toEqual(before);

    await trigger(page).tap();
    await expectMenuWithin(page, wide);
    for (const name of ['Copier', 'Coller ici', 'Grouper', 'Dupliquer']) await expect(await contextCommand(menu(page), name)).toBeInViewport({ ratio: 1 });
    const menuBox = await menu(page).boundingBox();
    const triggerBox = await trigger(page).boundingBox();
    expect(menuBox && triggerBox && (menuBox.x >= triggerBox.x + triggerBox.width
      || triggerBox.x >= menuBox.x + menuBox.width)).toBe(true);
    await action(page, 'Dupliquer').tap();
    await expect(menu(page)).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page, boardId)).objects.length).toBe(4);
    const after = await snapshot(page, boardId);
    expect(after.revision).toBe(before.revision + 2);
    const copies = after.objects.filter(object => object.id !== shape.id && object.id !== text.id);
    expect(copies).toEqual(expect.arrayContaining([shape, text].map(({ type, text, w, h }) => expect.objectContaining({ type, text, w, h }))));
    expect(after.objects.filter(object => object.id === shape.id || object.id === text.id)).toEqual(before.objects);
  } finally { await session.detach(); }
});
}
