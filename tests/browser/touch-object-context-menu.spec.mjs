import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const viewport = { width: 390, height: 844 };
test.use({ viewport, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const trigger = page => button(page, 'Plus d’actions pour la sélection');
const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const action = (page, name) => menu(page).getByRole('menuitem', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });

async function fixture(page) {
  await registerByApi(page, 'Anne Actions tactiles');
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -124, y: -143, w: 156, h: 95, text: 'Repère à dupliquer' };
  const text = { id: randomUUID(), type: 'text', x: -38, y: 55, w: 144, h: 86, text: 'Repère à lire' };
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
  const environment = await page.evaluate(() => ({ width: innerWidth, touch: navigator.maxTouchPoints }));
  expect(environment.width).toBe(viewport.width);
  expect(environment.touch).toBeGreaterThan(0);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible();
  return { canvas, writes };
}

async function tapObject(canvas, object) {
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  await canvas.tap({ position: { x: Math.round(box.width / 2 + object.x + object.w / 2),
    y: Math.round(box.height / 2 + object.y + object.h / 2) } });
}

async function openProperties(page) {
  const open = button(page, 'Afficher le plan du tableau');
  if (await open.isVisible()) await open.tap();
  await button(page.getByRole('group', { name: 'Vues du tableau', exact: true }), 'Propriétés').tap();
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

async function openSelectionMenu(page) {
  await expect(trigger(page)).toBeVisible();
  await trigger(page).tap();
  await expectMenuWithin(page, viewport);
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
    const before = await snapshot(reader, boardId);
    await tapObject(canvas, text);
    await expectSelected(reader, text);
    await openSelectionMenu(reader);
    await expect(action(reader, 'Propriétés')).toBeEnabled();
    for (const name of ['Dupliquer', 'Supprimer', 'Couper', 'Coller ici', 'Mettre au premier plan', 'Ajouter un lien associé', 'Commenter l’objet']) {
      await expect(action(reader, name)).toHaveCount(0);
    }
    await dismissToTrigger(reader);
    await openSelectionMenu(reader);
    await action(reader, 'Propriétés').tap();
    await expect(menu(reader)).toHaveCount(0);
    const selected = properties(reader).getByRole('textbox', { name: 'Texte', exact: true });
    await expect(selected).toHaveValue(text.text);
    await expect(selected).toHaveAttribute('readonly', '');
    expect(await snapshot(reader, boardId)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await readerContext.close(); }
});
