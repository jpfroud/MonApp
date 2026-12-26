import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const horizontal = view => view.getByRole('spinbutton', { name: 'Position horizontale', exact: true });

async function openObject(view, boardId, objectId, section) {
  await view.goto(`/?board=${boardId}#object=${objectId}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(view, section);
  await expect(horizontal(view)).toBeVisible();
}

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

test('a nested frame and its contents move and undo together while presentation lists the roots', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Aline'), registerByApi(reader, 'Camille')]);
    const outer = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 640, h: 410, text: 'Accueil de l’atelier' };
    const inner = { id: randomUUID(), type: 'frame', x: 72, y: 68, w: 380, h: 240, text: 'Exercice imbriqué' };
    const note = { id: randomUUID(), type: 'sticky', x: 130, y: 130, w: 150, h: 90, text: 'Consigne', frameParentId: inner.id };
    const last = { id: randomUUID(), type: 'frame', x: 800, y: 0, w: 640, h: 410, text: 'Décisions' };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Zones de l’atelier', objects: [note, inner, outer, last] },
    });
    expect(imported.status()).toBe(201);
    const { id } = (await imported.json()).board;
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([
      openObject(page, id, inner.id, 'Disposition et position'),
      openObject(reader, id, note.id, 'Disposition et position'),
    ]);
    await expect(horizontal(reader)).toBeDisabled();
    await expect(button(reader, 'Modifier la zone parente')).toHaveCount(0);

    await button(page, 'Modifier la zone parente').click();
    const chooseParent = page.getByRole('combobox', { name: 'Zone parente', exact: true });
    await expect(chooseParent).toBeFocused();
    await chooseParent.selectOption(outer.id);
    await expect(chooseParent).toHaveCount(0);
    await expect.poll(async () => (await snapshot(reader, id)).objects.find(object => object.id === inner.id)?.frameParentId).toBe(outer.id);

    await openObject(page, id, outer.id, 'Disposition et position');
    const before = await snapshot(reader, id);
    const offset = 185;
    const movedIds = new Set([outer.id, inner.id, note.id]);
    const movedObjects = before.objects.map(object => movedIds.has(object.id) ? { ...object, x: object.x + offset } : object);
    const position = horizontal(page);
    await expect(position).toHaveValue(String(outer.x));
    await position.fill(String(outer.x + offset));
    await position.press('Tab');
    await expect(horizontal(reader)).toHaveValue(String(note.x + offset));
    await expect.poll(() => snapshot(reader, id)).toMatchObject({ revision: before.revision + 3, objects: movedObjects });

    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await page.getByTestId('board-canvas').press('Control+z');
    await expect(horizontal(reader)).toHaveValue(String(note.x));
    await expect.poll(() => snapshot(reader, id)).toMatchObject({ revision: before.revision + 6, objects: before.objects });

    await button(page, 'Options du tableau').click();
    const views = await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(views, 'Présenter').click();
    const controls = page.getByRole('region', { name: 'Commandes de présentation', exact: true });
    const deck = controls.getByRole('combobox', { name: 'Zone présentée', exact: true });
    await expect(deck.locator('option')).toHaveText([outer.text, last.text]);
  } finally {
    await context.close();
  }
});

test('canvas dragging nests frames, moves their contents together and allows a Ctrl overlay', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Aline');
  const root = { id: randomUUID(), type: 'frame', x: 300, y: 80, w: 360, h: 270, text: 'Accueil' };
  const leaf = { id: randomUUID(), type: 'frame', x: 72, y: 160, w: 136, h: 86, text: 'Croquis' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Glisser les zones', objects: [root, leaf] } });
  expect(imported.status()).toBe(201);
  const { id } = (await imported.json()).board;
  const startView = { x: 350, y: 220, zoom: 1 };
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: startView })).status()).toBe(200);

  let view;
  const sent = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') view = message.view;
      if (message.type === 'op' || message.type === 'op-batch-area') sent.push(message);
    });
  });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  const canvas = page.getByTestId('board-canvas');
  const current = async () => {
    const board = await snapshot(page, id);
    return { revision: board.revision, root: board.objects.find(object => object.id === root.id), leaf: board.objects.find(object => object.id === leaf.id) };
  };

  // Saisir sous le bord : le bord lui-même redimensionne une zone déjà sélectionnée.
  async function drag(frame, destination, revision, ctrl = false) {
    const { from, to } = await canvas.evaluate((node, { frame, destination, view }) => {
      const rect = node.getBoundingClientRect();
      const screen = ({ x, y }) => ({
        x: rect.left + node.clientWidth / 2 + (x + frame.w / 2 - view.x) * view.zoom,
        y: rect.top + node.clientHeight / 2 + (y + 14 - view.y) * view.zoom,
      });
      return { from: screen(frame), to: screen(destination) };
    }, { frame, destination, view });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    if (ctrl) await page.keyboard.down('Control');
    try {
      await page.mouse.move(to.x, to.y, { steps: 5 });
      await page.mouse.up();
    } finally { if (ctrl) await page.keyboard.up('Control'); }
    await expect.poll(async () => (await current()).revision).toBe(revision);
    const updated = await current();
    const moved = frame.id === root.id ? updated.root : updated.leaf;
    expect(Math.abs(moved.x - destination.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(moved.y - destination.y)).toBeLessThanOrEqual(1);
    // The next drag targets this position on the canvas after the editor has published it.
    await showObjectProperties(page, 'Disposition et position');
    await expect(horizontal(page)).toHaveValue(String(Math.round(moved.x * 10) / 10));
    await expect(page.getByRole('spinbutton', { name: 'Position verticale', exact: true }))
      .toHaveValue(String(Math.round(moved.y * 10) / 10));
    return updated;
  }

  const nested = await drag(leaf, { x: 398, y: 157 }, 1);
  expect(nested.leaf.frameParentId).toBe(root.id);
  expect(nested.root).toEqual(root);

  // The child's toolbar must not intercept the next pointerdown near the parent's top edge.
  await expect.poll(() => canvas.evaluate((node, { frame, view }) => {
    const rect = node.getBoundingClientRect();
    const x = rect.left + node.clientWidth / 2 + (frame.x + frame.w / 2 - view.x) * view.zoom;
    const y = rect.top + node.clientHeight / 2 + (frame.y + 14 - view.y) * view.zoom;
    return document.elementFromPoint(x, y) === node;
  }, { frame: nested.root, view })).toBe(true);
  const beforeParentDrag = sent.length;
  const moved = await drag(nested.root, { x: 395, y: 190 }, 3);
  const dx = moved.root.x - nested.root.x;
  const dy = moved.root.y - nested.root.y;
  expect(moved.leaf).toMatchObject({ x: nested.leaf.x + dx, y: nested.leaf.y + dy, frameParentId: root.id });
  const parentGesture = sent.slice(beforeParentDrag);
  expect(parentGesture).toHaveLength(1);
  expect(parentGesture[0].type).toBe('op-batch-area');
  expect(new Set(parentGesture[0].operations.map(operation => operation.objectId))).toEqual(new Set([root.id, leaf.id]));

  const detached = await drag(moved.leaf, leaf, 4);
  expect(detached.leaf.frameParentId).toBeNull();
  const overlay = await drag(detached.leaf, moved.leaf, 5, true);
  expect(overlay.leaf.frameParentId).toBeNull();
  expect(overlay.leaf.x).toBeGreaterThan(overlay.root.x);
  expect(overlay.leaf.y).toBeGreaterThan(overlay.root.y);
  expect(overlay.leaf.x + overlay.leaf.w).toBeLessThan(overlay.root.x + overlay.root.w);
  expect(overlay.leaf.y + overlay.leaf.h).toBeLessThan(overlay.root.y + overlay.root.h);
});
