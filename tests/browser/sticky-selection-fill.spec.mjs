import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openBoardSearch, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('equivalent white fills share one active swatch without rewriting either note', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Teinte identique');
  const first = { id: randomUUID(), type: 'sticky', text: 'Blanc court', x: -210, y: -70, w: 138, h: 96, fill: '#fff' };
  const second = { ...first, id: randomUUID(), text: 'Blanc long', x: 60, fill: '#ffffff' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Couleurs équivalentes', objects: [first, second] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const read = async () => (await (await page.request.get(path)).json());
  const before = await read();
  expect(before.objects.map(object => object.fill).sort()).toEqual(['#fff', '#ffffff']);
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).ok()).toBe(true);
  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
      if (message.type.startsWith('op')) writes.push(message);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  const closePanel = button(page, 'Fermer le volet');
  if (await closePanel.isVisible()) await closePanel.click();
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  await canvas.click({ position: { x: bounds.width / 2 + first.x + first.w / 2, y: bounds.height / 2 + first.y + first.h / 2 } });
  await canvas.click({ position: { x: bounds.width / 2 + second.x + second.w / 2, y: bounds.height / 2 + second.y + second.h / 2 }, modifiers: ['Shift'] });
  const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const trigger = button(toolbar, 'Couleur des post-it');
  await expect(trigger).toHaveAccessibleDescription('Couleur actuelle blanc.');
  await trigger.click();
  const white = button(toolbar, 'Appliquer la couleur Blanc');
  await expect(white).toHaveAttribute('aria-pressed', 'true');
  await white.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect((await read()).revision).toBe(before.revision);
  await trigger.click();
  await button(toolbar, 'Appliquer la couleur Menthe').click();
  await expect.poll(async () => (await read()).revision).toBe(before.revision + 2);
  expect(writes).toHaveLength(1);
  expect((await read()).objects.map(object => object.fill)).toEqual(['#bde9e1', '#bde9e1']);
});

test('one palette changes compatible notes together and restores their exact mixed fills', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Palette multiple');
  const first = { id: randomUUID(), type: 'sticky', text: 'Première idée', x: -250, y: -79, w: 138, h: 96,
    color: '#bde9e1', fontWeight: 'bold', stickySketch: [[[200, 300], [750, 300]]] };
  const other = { ...first, id: randomUUID(), text: 'Deuxième idée', x: -28, color: '#cbdcfa', fill: '#f5c8d3' };
  const locked = { ...other, id: randomUUID(), text: 'Protégée', x: 208, locked: true };
  const shape = { id: randomUUID(), type: 'rect', text: 'Rectangle', x: -264, y: 120, w: 121, h: 84 };
  const source = { ...first, id: randomUUID(), text: 'Note source' };
  const copyId = randomUUID();
  async function importBoard(name, objects) {
    const response = await page.request.post('/api/boards/import', { data: { name, objects } });
    expect(response.status()).toBe(201);
    return (await response.json()).board.id;
  }
  const [id, sourceBoardId] = await Promise.all([
    importBoard('Couleurs de plusieurs idées', [first, other, locked, shape]), importBoard('Origine de la note', [source]),
  ]);
  const path = `/api/boards/${id}`;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  async function readBoard() {
    const response = await page.request.get(path, { headers });
    expect(response.status()).toBe(200);
    return response.json();
  }
  async function scene() {
    const { revision, objects } = await readBoard();
    return { revision, objects };
  }
  const { draftScope } = await readBoard();
  const copied = await page.request.post(path + '/synced-copies', { headers, data: {
    id: copyId, draftScope, sourceBoardId, sourceObjectId: source.id, x: 151, y: 124,
  } });
  expect(copied.status()).toBe(201);
  const before = await scene();
  const linked = before.objects.find(object => object.id === copyId);
  expect(linked).toBeTruthy();
  const startView = { x: 0, y: 0, zoom: 1 };
  expect((await page.request.put(path + '/start-view', { data: startView })).status()).toBe(200);
  let view;
  let holdCustom = false;
  const heldReceipts = [];
  let heldOperations = 0;
  await page.routeWebSocket(url => url.pathname === path + '/live', route => {
    const upstream = route.connectToServer();
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const entries = message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : [];
      const customChanges = entries.filter(entry => entry.op?.patch?.fill === '#335577').length;
      if (holdCustom && customChanges) {
        heldOperations += customChanges;
        heldReceipts.push(() => route.send(wire));
      } else route.send(wire);
    });
  });
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') view = message.view;
      if (message.type.startsWith('op')) writes.push(message);
    });
  });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => view).toMatchObject(startView);
  await openBoardSearch(page);
  const canvas = page.getByTestId('board-canvas');
  const palette = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const lilac = button(palette, 'Appliquer la couleur Lilas');
  const mixed = 'Plusieurs couleurs sont sélectionnées.';
  async function pick(object, add = false) {
    const box = await canvas.boundingBox();
    const position = {
      x: box.width / 2 + (object.x + object.w / 2 - view.x) * view.zoom,
      y: box.height / 2 + (object.y + object.h / 2 - view.y) * view.zoom,
    };
    await canvas.click({ position, modifiers: add ? ['Shift'] : [] });
  }
  const fills = (fill, delta) => ({ revision: before.revision + delta, objects: before.objects.map(object =>
    object.id === first.id || object.id === other.id ? { ...object, fill } : object) });

  await pick(first);
  await pick(other, true);
  const colors = button(palette, 'Couleur des post-it');
  await expect(colors).toHaveAccessibleDescription(mixed);
  await colors.press('Enter');
  await expect(palette.getByRole('button', { name: /^Appliquer la couleur /u, pressed: true })).toHaveCount(0);
  await lilac.press('Enter');
  await expect(colors).toHaveAccessibleDescription('Couleur actuelle lilas.');
  await expect.poll(scene).toEqual(fills('#d8d2fc', 2));
  await colors.click();
  await expect(lilac).toHaveAttribute('aria-pressed', 'true');
  await button(palette, 'Couleur personnalisée').click();
  const hexField = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
  await hexField.fill('#335577');
  holdCustom = true;
  await button(palette, 'Ajouter').click();
  await expect.poll(() => heldOperations).toBe(2);
  await expect(hexField).toHaveCount(0);
  // Ouvert et validé à la souris, le panneau rend le clavier au tableau (lot 101).
  await expect(canvas).toBeFocused();
  // Une couleur demandée pendant l’envoi attend sa réception : rien ne part avant.
  await colors.press('Enter');
  await button(palette, 'Appliquer la couleur Menthe').press('Enter');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(writes).toHaveLength(2);
  await expect.poll(scene).toEqual(fills('#335577', 4));
  holdCustom = false;
  heldReceipts.forEach(deliver => deliver());
  await expect(colors).toHaveAccessibleDescription('Couleur actuelle menthe.');
  await expect.poll(scene).toEqual(fills('#bde9e1', 6));
  expect(writes).toHaveLength(3);
  // Elle garde sa propre étape d’annulation.
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect(colors).toHaveAccessibleDescription('Couleur actuelle #335577.');
  await expect.poll(scene).toEqual(fills('#335577', 8));
  const undo = button(page, 'Annuler (Ctrl+Z)');
  await undo.click();
  await expect.poll(scene).toEqual(fills('#d8d2fc', 10));
  await undo.click();
  await expect.poll(scene).toEqual({ revision: before.revision + 12, objects: before.objects });
  await expect(colors).toHaveAccessibleDescription(mixed);
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await redo.click();
  await expect.poll(scene).toEqual(fills('#d8d2fc', 14));
  await redo.click();
  const after = fills('#335577', 16);
  await expect.poll(scene).toEqual(after);

  const selectionIds = [first.id, other.id].sort();
  expect(writes).toHaveLength(8);
  for (const packet of writes) {
    expect(packet.type).toBe('op-batch');
    expect(packet.operations.map(operation => operation.objectId).sort()).toEqual(selectionIds);
    for (const operation of packet.operations) expect(Object.keys(operation.patch)).toEqual(['fill']);
  }
  for (const excluded of [locked, shape, linked]) {
    await canvas.press('Escape');
    await pick(first);
    await pick(excluded, true);
    await expect(button(page, 'Couleur des post-it')).toHaveCount(0);
  }
  await canvas.press('Escape');
  await pick(first);
  await pick(other, true);
  await colors.press('Enter');
  await button(palette, 'Couleur personnalisée').press('Enter');
  const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
  await hex.fill('#112233');
  await pick(locked, true);
  await expect(colors).toHaveCount(0);
  await expect(hex).toHaveCount(0);
  await expect.poll(scene).toEqual(after);
  expect(writes).toHaveLength(8);
});
