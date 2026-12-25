import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, contextCommand, createBoardByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const mime = 'application/x-canevif-selection';
const header = 'Canevif/1\n';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function archive(page, boardId, owner) {
  const response = await page.request.get(`/api/boards/${boardId}/native-archive`, {
    headers: { ...owner, 'X-Canevif-Native-Archive-Version': '3' },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

async function fixture(page, { withFree = false, withPrototype = false } = {}) {
  await registerByApi(page, 'Anne Copie en grille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const owner = { 'X-Canevif-Account': user.id };
  const frame = { id: randomUUID(), type: 'frame', text: 'Atelier', x: -178.1, y: 120, w: 420, h: 100 };
  const note = (text, offset) => ({ id: randomUUID(), type: 'sticky', text, x: frame.x + 20 + offset,
    y: frame.y + 20, w: 164, h: 60, frameParentId: frame.id });
  const target = withPrototype
    ? { id: randomUUID(), type: 'frame', text: 'Écran de destination', x: 368, y: 120, w: 200, h: 140 }
    : undefined;
  const first = { ...note('Idée Z', 0), stickySketch: [[[200, 300], [750, 300]]], ...(target && { prototypeTargetId: target.id }) };
  const second = note('Idée A', 188);
  const free = withFree ? { id: randomUUID(), type: 'sticky', text: 'Post-it libre', x: 368, y: 145, w: 164, h: 60 } : undefined;
  const gridAreas = [{ objectId: frame.id, noteIds: [first.id, second.id] }];
  const format = { version: 1, label: { basis: first.text, runs: [{ start: 0, end: 4, bold: true, family: 'serif' }] } };
  const scene = { objects: [frame, second, first, ...(free ? [free] : []), ...(target ? [target] : [])], gridAreas, textFormats: [{ objectId: first.id, format }] };
  const imported = await page.request.post('/api/boards/import', { headers: owner, data: {
    format: 'canevif-board', version: 3, name: 'Source de grille', scene,
  } });
  expect(imported.status()).toBe(201);
  const source = (await imported.json()).board.id;
  const destination = await createBoardByApi(page, 'Destination de grille');
  return { frame, first, second, free, target, source, destination, owner, format };
}

async function open(page, id, objectId) {
  await page.goto(`/?board=${id}${objectId ? '#object=' + objectId : ''}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (objectId) {
    const properties = await showObjectProperties(page, 'Disposition et position');
    await expect(properties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('420');
    await button(properties, 'Fermer le volet').click();
    await expect(properties).toHaveCount(0);
  }
}

async function showSelectionProperties(page) {
  await page.mouse.move(720, 30);
  await canvas(page).press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
}

// Le centrage vise la surface que les barres laissent libre, pas le milieu du canevas.
async function freeCentreOffset(page) {
  return page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const canvas = box('[data-testid="board-canvas"]');
    const left = Math.ceil(box('.board-toolbar').right);
    const top = box('.board-header').bottom;
    const bottom = box('.board-bottom').top;
    return { x: (left + canvas.right) / 2 - (canvas.left + canvas.right) / 2, y: (top + bottom) / 2 - (canvas.top + canvas.bottom) / 2 };
  });
}

async function copy(page) {
  return canvas(page).evaluate((surface, type) => {
    const clipboardData = new DataTransfer();
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    surface.dispatchEvent(event);
    return clipboardData.getData(type);
  }, mime);
}

async function paste(page, text) {
  await canvas(page).evaluate((surface, content) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', content);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    surface.dispatchEvent(event);
  }, text);
}

function assertGrid(board, area, f) {
  const byId = new Map(board.objects.map(object => [object.id, object]));
  const frame = byId.get(area.objectId);
  const notes = area.noteIds.map(id => byId.get(id));
  expect(frame).toMatchObject({ type: 'frame', w: 420, h: 100 });
  expect(notes.map(({ text }) => text)).toEqual([f.first.text, f.second.text]);
  expect(notes.map(({ frameParentId }) => frameParentId)).toEqual([frame.id, frame.id]);
  expect(notes.map(({ stickySketch }) => stickySketch)).toEqual([f.first.stickySketch, undefined]);
  expect(notes.map(({ x, y }) => [x, y])).toEqual([[frame.x + 20, frame.y + 20], [frame.x + 20 + 188, frame.y + 20]]);
  expect(board.textFormats.find(entry => entry.objectId === notes[0].id)?.format).toEqual(f.format);
}

test('duplicating only the frame creates an empty independent grid with exact undo and redo', async ({ page }) => {
  const f = await fixture(page);
  await open(page, f.source, f.frame.id);
  const before = await archive(page, f.source, f.owner);
  await canvas(page).press('Shift+F10');
  await (await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Dupliquer la zone sans son contenu')).click({ timeout: 5000 });
  await expect.poll(async () => (await archive(page, f.source, f.owner)).gridAreas.length).toBe(2);
  const duplicate = await archive(page, f.source, f.owner);
  expect(duplicate.objects.filter(object => before.objects.some(source => source.id === object.id))).toEqual(before.objects);
  expect(duplicate.textFormats).toEqual(before.textFormats);
  const empty = duplicate.gridAreas.find(entry => entry.objectId !== f.frame.id);
  expect(empty?.noteIds).toEqual([]);
  expect(duplicate.objects.filter(object => !before.objects.some(source => source.id === object.id)))
    .toMatchObject([{ id: empty.objectId, type: 'frame', text: f.frame.text, w: f.frame.w }]);

  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, f.source, f.owner)).gridAreas).toEqual(before.gridAreas);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await archive(page, f.source, f.owner)).gridAreas).toEqual(duplicate.gridAreas);
});

test('Alt+Shift drag places a grid shell using the empty dimensions', async ({ page }) => {
  const f = await fixture(page);
  const before = await archive(page, f.source, f.owner);
  const startView = await page.request.put(`/api/boards/${f.source}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(startView.status()).toBe(200);
  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${f.source}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') view = frame.view;
    });
  });
  await open(page, f.source);
  await expect.poll(() => view).toMatchObject({ x: 0, y: 0, zoom: 1 });
  const box = await canvas(page).boundingBox();
  const start = { x: box.x + box.width / 2 + f.frame.x + 14, y: box.y + box.height / 2 + f.frame.y - 14 };
  const offset = { x: 96, y: -70 };
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + offset.x, start.y + offset.y, { steps: 4 });
    expect(await archive(page, f.source, f.owner)).toEqual(before);
    await page.mouse.up();
  } finally {
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
  }
  await expect.poll(async () => (await archive(page, f.source, f.owner)).gridAreas.length).toBe(2);
  const after = await archive(page, f.source, f.owner);
  const empty = after.gridAreas.find(entry => entry.objectId !== f.frame.id);
  expect(empty?.noteIds).toEqual([]);
  const shell = after.objects.find(object => object.id === empty.objectId);
  expect(shell).toMatchObject({ w: f.frame.w, h: 80, text: f.frame.text });
  expect(shell.x).toBeCloseTo(f.frame.x + offset.x, 5);
  expect(shell.y).toBeCloseTo(f.frame.y + offset.y, 5);
  expect(after.objects.filter(object => before.objects.some(source => source.id === object.id))).toEqual(before.objects);
});

test('copy and duplicate preserve native grid history and exact redo identities', async ({ page }) => {
  const f = await fixture(page);
  await open(page, f.source, f.frame.id);
  const source = await archive(page, f.source, f.owner);
  const encoded = await copy(page);
  expect(encoded.startsWith(header)).toBe(true);
  expect(JSON.parse(encoded.slice(header.length))).toMatchObject({ version: 3, gridAreas: source.gridAreas, textFormats: source.textFormats });

  await canvas(page).press('ControlOrMeta+d');
  await expect.poll(async () => (await archive(page, f.source, f.owner)).gridAreas.length).toBe(2);
  const duplicate = await archive(page, f.source, f.owner);
  assertGrid(duplicate, duplicate.gridAreas.find(entry => entry.objectId !== f.frame.id), f);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, f.source, f.owner)).objects).toEqual(source.objects);

  const packets = [];
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    if (url.pathname !== `/api/boards/${f.destination}/live` || url.searchParams.get('gridAreaCopy') !== '1') return;
    socket.on('framesent', ({ payload }) => {
      const packet = JSON.parse(String(payload));
      if (packet.type.endsWith('-grid-areas')) packets.push(packet);
    });
  });
  await open(page, f.destination);
  await paste(page, encoded);
  await expect.poll(async () => (await archive(page, f.destination, f.owner)).objects.length).toBe(3);
  const pasted = await archive(page, f.destination, f.owner);
  const [area] = pasted.gridAreas;
  assertGrid(pasted, area, f);
  expect(pasted.objects.every(({ id }) => !source.objects.some(item => item.id === id))).toBe(true);
  await expect.poll(() => packets.length).toBe(1);
  expect(packets[0].id).toBe(packets[0].operations[0].id);
  const createdIds = packets[0].operations.map(({ object }) => object.id);
  expect(createdIds[0]).toBe(area.objectId);

  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, f.destination, f.owner)).objects).toEqual([]);
  await expect.poll(() => packets.length).toBe(2);
  expect(packets[1].type).toBe('op-batch-delete-grid-areas');
  expect(packets[1].operations.map(({ objectId, expectedCreatedRevision }) => [objectId, expectedCreatedRevision]))
    .toEqual(createdIds.map((id, index) => [id, index + 1]).reverse());

  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(async () => (await archive(page, f.destination, f.owner)).objects).toEqual(pasted.objects);
  await expect.poll(() => packets.length).toBe(3);
  expect(packets[2].operations.map(({ object }) => object.id)).toEqual(createdIds);
  expect(packets[2].expectedDeletions)
    .toEqual(packets[1].operations.map(({ objectId }, index) => ({ objectId, revision: 4 + index })));
  const redone = await archive(page, f.destination, f.owner);
  assertGrid(redone, redone.gridAreas[0], f);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, f.destination, f.owner)).objects).toEqual([]);
  await expect.poll(() => packets[3]?.operations.map(({ expectedCreatedRevision }) => expectedCreatedRevision)).toEqual([9, 8, 7]);
});

test('pasting V3 on a connection without the grid capability does not create free frames', async ({ page }) => {
  const f = await fixture(page);
  await open(page, f.source, f.frame.id);
  const encoded = await copy(page);
  expect(JSON.parse(encoded.slice(header.length)).version).toBe(3);
  const sent = [];
  await page.routeWebSocket(url => url.pathname === `/api/boards/${f.destination}/live`, socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type !== 'snapshot') return socket.send(raw);
      delete message.gridAreaCopyBatches;
      socket.send(JSON.stringify(message));
    });
    socket.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type.startsWith('op')) sent.push(message.type);
      server.send(raw);
    });
  });
  await open(page, f.destination);
  await paste(page, encoded);
  await expect(page.getByText('Ce serveur ne permet pas de coller ou de dupliquer une zone en grille.', { exact: true })).toBeVisible();
  expect((await archive(page, f.destination, f.owner)).objects).toEqual([]);
  expect(sent).toEqual([]);
});

test('cut waits for the clipboard, then undo and redo only affect the original grid and its selected companion', async ({ page, context }) => {
  const f = await fixture(page, { withFree: true });
  const startView = { x: f.frame.x + f.frame.w / 2, y: f.frame.y + f.frame.h / 2, zoom: 1 };
  expect((await page.request.put(`/api/boards/${f.source}/start-view`, { data: startView })).status()).toBe(200);
  const before = await archive(page, f.source, f.owner);
  const release = Promise.withResolvers();
  const writes = [];
  const packets = [];
  let view;
  await page.exposeFunction('holdGridCutClipboard', async text => {
    writes.push(text);
    await release.promise;
  });
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${f.source}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const packet = JSON.parse(String(payload));
      if (packet.type === 'view') view = packet.view;
      if (packet.type.endsWith('-grid-areas')) packets.push(packet);
    });
  });
  try {
    await open(page, f.source, f.frame.id);
    const offset = await freeCentreOffset(page);
    await expect.poll(() => view?.zoom === startView.zoom && Math.abs(view.x + offset.x - startView.x) < 0.001
      && Math.abs(view.y + offset.y - startView.y) < 0.001).toBe(true);
    const surface = canvas(page);
    const bounds = await surface.boundingBox();
    expect(bounds).toBeTruthy();
    await surface.click({ modifiers: ['Shift'], position: {
      x: bounds.width / 2 + (f.free.x + f.free.w / 2 - view.x) * view.zoom,
      y: bounds.height / 2 + (f.free.y + f.free.h / 2 - view.y) * view.zoom,
    } });
    await showSelectionProperties(page);
    await expect(page.getByText('2 objets', { exact: true })).toBeVisible();
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: text => window.holdGridCutClipboard(text) });
    });
    await canvas(page).press('ControlOrMeta+x');
    await expect.poll(() => writes.length).toBe(1);
    expect(await archive(page, f.source, f.owner)).toEqual(before);
    expect(packets).toEqual([]);
    await expect(page.getByText('Zone en grille coupée.', { exact: true })).toHaveCount(0);
    const encoded = writes[0];
    const payload = JSON.parse(encoded.slice(header.length));
    expect(payload).toMatchObject({
      version: 3, gridAreas: before.gridAreas, textFormats: before.textFormats,
    });
    expect(payload.objects).toEqual(expect.arrayContaining([f.free]));

    release.resolve();
    await expect(page.getByText('Zone en grille coupée.', { exact: true })).toBeVisible();
    await expect.poll(async () => (await archive(page, f.source, f.owner)).objects).toEqual([]);
    expect(packets[0]).toMatchObject({ type: 'op-batch-cut-grid-areas', expectedScene: { observedRevision: before.revision } });
    const deletedIds = packets[0].operations.map(({ objectId }) => objectId);
    expect(deletedIds).toHaveLength(4);
    for (const note of [f.first, f.second]) expect(deletedIds.indexOf(note.id)).toBeLessThan(deletedIds.indexOf(f.frame.id));

    const receiving = await context.newPage();
    try {
      await open(receiving, f.destination);
      await paste(receiving, encoded);
      await expect.poll(async () => (await archive(receiving, f.destination, f.owner)).objects.length).toBe(4);
      const destination = await archive(receiving, f.destination, f.owner);
      assertGrid(destination, destination.gridAreas[0], f);
      expect(destination.gridAreas[0].objectId).not.toBe(f.frame.id);
      expect(destination.objects.find(object => object.text === f.free.text)?.frameParentId ?? null).toBeNull();

      await button(page, 'Annuler (Ctrl+Z)').click();
      await expect.poll(async () => (await archive(page, f.source, f.owner)).objects).toEqual(before.objects);
      const restored = await archive(page, f.source, f.owner);
      expect(restored.gridAreas).toEqual(before.gridAreas);
      expect(restored.textFormats).toEqual(before.textFormats);
      await expect.poll(() => packets[1]?.type).toBe('op-batch-create-grid-areas');
      expect(packets[1].expectedDeletions).toEqual(packets[0].operations.map(({ objectId }, index) => ({
        objectId, revision: before.revision + index + 1,
      })));

      await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
      await expect.poll(async () => (await archive(page, f.source, f.owner)).objects).toEqual([]);
      await expect.poll(() => packets[2]?.type).toBe('op-batch-cut-grid-areas');
      expect(packets[2].operations.map(({ objectId }) => objectId)).toEqual(deletedIds);
      expect(writes).toEqual([encoded]);
      expect(await archive(receiving, f.destination, f.owner)).toEqual(destination);
    } finally { await receiving.close(); }
  } finally { release.resolve(); }
});

test('undo cut restores the original grid and its prototype target before its hotspot', async ({ page }) => {
  const f = await fixture(page, { withPrototype: true });
  const startView = { x: f.frame.x + f.frame.w / 2, y: f.frame.y + f.frame.h / 2, zoom: 1 };
  expect((await page.request.put(`/api/boards/${f.source}/start-view`, { data: startView })).status()).toBe(200);
  const before = await archive(page, f.source, f.owner);
  const ids = before.objects.map(({ id }) => id);
  expect(ids.indexOf(f.first.id)).toBeLessThan(ids.indexOf(f.target.id));
  expect(before.objects.find(({ id }) => id === f.first.id)?.prototypeTargetId).toBe(f.target.id);
  const packets = [];
  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${f.source}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const packet = JSON.parse(String(payload));
      if (packet.type === 'view') view = packet.view;
      if (packet.type === 'op-batch-cut-grid-areas' || packet.type === 'op-batch-create-grid-areas') packets.push(packet);
    });
  });
  await open(page, f.source, f.frame.id);
  const offset = await freeCentreOffset(page);
  await expect.poll(() => view?.zoom === startView.zoom && Math.abs(view.x + offset.x - startView.x) < 0.001
    && Math.abs(view.y + offset.y - startView.y) < 0.001).toBe(true);
  const surface = canvas(page);
  const bounds = await surface.boundingBox();
  expect(bounds).toBeTruthy();
  await surface.click({ modifiers: ['Shift'], position: {
    x: bounds.width / 2 + (f.target.x + f.target.w / 2 - view.x) * view.zoom,
    y: bounds.height / 2 + (f.target.y - 12 - view.y) * view.zoom,
  } });
  await showSelectionProperties(page);
  await expect(page.getByText('2 objets', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => {} });
  });

  await surface.press('ControlOrMeta+x');
  await expect(page.getByText('Zone en grille coupée.', { exact: true })).toBeVisible();
  await expect.poll(async () => (await archive(page, f.source, f.owner)).objects).toEqual([]);

  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await archive(page, f.source, f.owner)).objects.length).toBe(ids.length);
  const restored = await archive(page, f.source, f.owner);
  expect(Object.fromEntries(restored.objects.map(object => [object.id, object])))
    .toEqual(Object.fromEntries(before.objects.map(object => [object.id, object])));
  expect(restored.gridAreas).toEqual(before.gridAreas);
  expect(restored.textFormats).toEqual(before.textFormats);
  expect(packets.map(({ type }) => type)).toEqual(['op-batch-cut-grid-areas', 'op-batch-create-grid-areas']);
  const restoredIds = packets[1].operations.map(({ object }) => object.id);
  expect(restoredIds.indexOf(f.target.id)).toBeLessThan(restoredIds.indexOf(f.first.id));
  expect(packets[1].expectedDeletions).toEqual(packets[0].operations.map(({ objectId }, index) => ({
    objectId, revision: before.revision + index + 1,
  })));
});

test('contextual cut leaves a complete grid untouched if clipboard permission is denied', async ({ page }) => {
  const f = await fixture(page);
  const before = await archive(page, f.source, f.owner);
  await open(page, f.source, f.frame.id);
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: undefined });
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => {
      throw new DOMException('Permission refusée en recette', 'NotAllowedError');
    } });
  });
  await canvas(page).press('Shift+F10');
  const cut = await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Couper');
  await expect(cut).toBeVisible();
  await cut.click();
  await expect(page.getByText('Le navigateur n’a pas autorisé l’écriture dans le presse-papiers. La zone est intacte.', { exact: true })).toBeVisible();
  await expect(page.getByText('Zone en grille coupée.', { exact: true })).toHaveCount(0);
  expect(await archive(page, f.source, f.owner)).toEqual(before);
});
