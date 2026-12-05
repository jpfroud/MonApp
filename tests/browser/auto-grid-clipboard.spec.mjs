import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const mime = 'application/x-monapp-selection';
const header = 'MonApp/1\n';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function archive(page, boardId, owner) {
  const response = await page.request.get(`/api/boards/${boardId}/native-archive`, {
    headers: { ...owner, 'X-MonApp-Native-Archive-Version': '3' },
  });
  expect(response.status()).toBe(200);
  return response.json();
}

async function fixture(page) {
  await registerByApi(page, 'Anne Copie en grille');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const owner = { 'X-MonApp-Account': user.id };
  const frame = { id: randomUUID(), type: 'frame', text: 'Atelier', x: -178.1, y: 120, w: 420, h: 100 };
  const note = (text, offset) => ({ id: randomUUID(), type: 'sticky', text, x: frame.x + 20 + offset,
    y: frame.y + 20, w: 164, h: 60, frameParentId: frame.id });
  const first = note('Idée Z', 0);
  const second = note('Idée A', 188);
  const gridAreas = [{ objectId: frame.id, noteIds: [first.id, second.id] }];
  const format = { version: 1, label: { basis: first.text, runs: [{ start: 0, end: 4, bold: true, family: 'serif' }] } };
  const scene = { objects: [frame, second, first], gridAreas, textFormats: [{ objectId: first.id, format }] };
  const imported = await page.request.post('/api/boards/import', { headers: owner, data: {
    format: 'canevif-board', version: 3, name: 'Source de grille', scene,
  } });
  expect(imported.status()).toBe(201);
  const source = (await imported.json()).board.id;
  const destination = await createBoardByApi(page, 'Destination de grille');
  return { frame, first, second, source, destination, owner, format };
}

async function open(page, id, objectId) {
  await page.goto(`/?board=${id}${objectId ? '#object=' + objectId : ''}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (objectId) await expect(page.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('420');
}

async function copy(page) {
  return canvas(page).evaluate((surface, type) => {
    const clipboardData = new DataTransfer();
    surface.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }));
    return clipboardData.getData(type);
  }, mime);
}

async function paste(page, text) {
  await canvas(page).evaluate((surface, content) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', content);
    surface.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, text);
}

function assertGrid(board, area, f) {
  const byId = new Map(board.objects.map(object => [object.id, object]));
  const frame = byId.get(area.objectId);
  const notes = area.noteIds.map(id => byId.get(id));
  expect(frame).toMatchObject({ type: 'frame', w: 420, h: 100 });
  expect(notes.map(({ text }) => text)).toEqual([f.first.text, f.second.text]);
  expect(notes.map(({ frameParentId }) => frameParentId)).toEqual([frame.id, frame.id]);
  expect(notes.map(({ x, y }) => [x, y])).toEqual([[frame.x + 20, frame.y + 20], [frame.x + 20 + 188, frame.y + 20]]);
  expect(board.textFormats.find(entry => entry.objectId === notes[0].id)?.format).toEqual(f.format);
}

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
