import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showObjectProperties } from './support.mjs';

test.use({ viewport: { width: 1360, height: 860 } });

const sticky = (text, x, y, w, h, extra = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w, h, ...extra });
const geometry = ({ x, y, w, h }) => ({ x, y, w, h });
const withDelta = (note, dw, dh) => ({ ...note, w: note.w + dw, h: note.h + dh });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });

async function importedBoard(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Taille des post-it', objects } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const start = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  return board.id;
}

async function openBoard(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  const openOutline = page.locator('.show-panel').getByRole('button', { name: 'Rechercher', exact: true });
  if (await openOutline.isVisible()) await openOutline.click();
  await page.getByRole('group', { name: 'Vues du tableau', exact: true })
    .getByRole('button', { name: 'Propriétés', exact: true }).click();
  await expect(properties(page)).toBeVisible();
  return page.getByTestId('board-canvas');
}

async function scene(page, board) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function expectGeometry(page, board, ...objects) {
  await expect.poll(async () => {
    const snapshot = await scene(page, board);
    return objects.map(({ id }) => {
      const object = snapshot.objects.find(item => item.id === id);
      return object && geometry(object);
    });
  }).toEqual(objects.map(geometry));
}

async function screenPoint(canvas, world) {
  const surface = await canvas.boundingBox();
  expect(surface).toBeTruthy();
  return { x: surface.x + surface.width / 2 + world.x, y: surface.y + surface.height / 2 + world.y };
}

async function clickObject(page, canvas, object) {
  const { x, y } = await screenPoint(canvas, { x: object.x + object.w / 2, y: object.y + object.h / 2 });
  await page.mouse.click(x, y);
}

async function selectPair(page, canvas, first, second) {
  await canvas.press('Escape');
  await clickObject(page, canvas, first);
  await page.keyboard.down('Shift');
  try { await clickObject(page, canvas, second); }
  finally { await page.keyboard.up('Shift'); }
  await showObjectProperties(page);
  await expect(properties(page).getByText('2 objets', { exact: true })).toBeVisible();
}

async function hoverGrip(page, canvas, object, corner) {
  const { x, y } = await screenPoint(canvas, {
    x: object.x + object.w + 5, y: object.y + (corner ? object.h + 5 : object.h / 2),
  });
  await page.mouse.move(x, y);
  return { x, y };
}

async function drag(page, from, delta) {
  await page.mouse.down();
  try { await page.mouse.move(from.x + delta.x, from.y + delta.y, { steps: 4 }); }
  finally { await page.mouse.up(); }
}

async function expectPeerGeometry(page, canvas, object) {
  await clickObject(page, canvas, object);
  await showObjectProperties(page, 'Disposition et position');
  for (const [label, field] of [['Position horizontale', 'x'], ['Position verticale', 'y'], ['Largeur', 'w'], ['Hauteur', 'h']]) {
    await expect(properties(page).getByRole('spinbutton', { name: label, exact: true })).toHaveValue(String(object[field]));
  }
}

test('resizing two differently sized sticky notes is one confirmed change and keeps the individual creation size', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Redimensionnement');
  const first = sticky('Premier post-it', -245, -132, 138, 104);
  const second = sticky('Second post-it', 86, -62, 196, 132);
  const board = await importedBoard(page, [first, second]);
  const socketOpening = page.waitForEvent('websocket', { predicate: socket => new URL(socket.url()).pathname === `/api/boards/${board}/live` });
  const canvas = await openBoard(page, board);
  const socket = await socketOpening;

  const peerContext = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const peer = await peerContext.newPage();
    const address = await registerByApi(peer, 'Benoît Redimensionnement');
    await grantByApi(page, board, address, 'editor');
    const peerCanvas = await openBoard(peer, board);
    await expectPeerGeometry(peer, peerCanvas, first);
    await expectPeerGeometry(peer, peerCanvas, second);

    await clickObject(page, canvas, first);
    const individualGrip = await hoverGrip(page, canvas, first, true);
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
    await drag(page, individualGrip, { x: 31, y: 18 });
    const remembered = withDelta(first, 31, 18);
    await expectGeometry(page, board, remembered, second);

    await selectPair(page, canvas, remembered, second);
    const east = await hoverGrip(page, canvas, second, false);
    await expect(canvas).toHaveCSS('cursor', 'ew-resize');
    await drag(page, east, { x: 40, y: 16 });
    const firstWide = withDelta(remembered, 40, 0), secondWide = withDelta(second, 40, 0);
    await expectGeometry(page, board, firstWide, secondWide);

    const southEast = await hoverGrip(page, canvas, firstWide, true);
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
    await drag(page, southEast, { x: 26, y: 22 });
    const firstFinal = withDelta(firstWide, 26, 22), secondFinal = withDelta(secondWide, 26, 22);
    await expectGeometry(page, board, firstFinal, secondFinal);
    await expectPeerGeometry(peer, peerCanvas, firstFinal);
    await expectPeerGeometry(peer, peerCanvas, secondFinal);

    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expectGeometry(page, board, firstWide, secondWide);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expectGeometry(page, board, firstFinal, secondFinal);
    await expectPeerGeometry(peer, peerCanvas, firstFinal);
    await expectPeerGeometry(peer, peerCanvas, secondFinal);

    const position = await screenPoint(canvas, { x: -156, y: 161 });
    await page.mouse.dblclick(position.x, position.y);
    const text = page.getByTestId('canvas-text-editor');
    await expect(text).toBeFocused();
    await text.fill('Nouveau post-it');
    await text.press('Control+Enter');
    await expect.poll(async () => (await scene(page, board)).objects.find(item => item.text === 'Nouveau post-it'))
      .toMatchObject({ type: 'sticky', w: remembered.w, h: remembered.h });

    // Let the already-open peer move one selected note while the resize gesture is held.
    await selectPair(page, canvas, firstFinal, secondFinal);
    const heldGrip = await hoverGrip(page, canvas, firstFinal, true);
    await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
    const moved = { ...secondFinal, x: secondFinal.x + 14 };
    const received = socket.waitForEvent('framereceived', { predicate: ({ payload }) => {
      const frame = JSON.parse(String(payload));
      const operations = frame.type === 'ops' ? frame.operations : [frame];
      return operations.some(({ op }) => op?.objectId === moved.id && op.patch?.x === moved.x);
    } });
    await page.mouse.down();
    try {
      await page.mouse.move(heldGrip.x + 31, heldGrip.y + 24, { steps: 4 });
      const x = properties(peer).getByRole('spinbutton', { name: 'Position horizontale', exact: true });
      await x.fill(String(moved.x));
      await x.press('Tab');
      await received;
      await expectGeometry(page, board, firstFinal, moved);
      await page.mouse.move(heldGrip.x + 42, heldGrip.y + 33, { steps: 4 });
    } finally { await page.mouse.up(); }
    await expectPeerGeometry(peer, peerCanvas, firstFinal);
    await expectPeerGeometry(peer, peerCanvas, moved);
    await expectGeometry(page, board, firstFinal, moved);
  } finally { await peerContext.close(); }
});

test('mixed, locked and read-only selections do not offer a shared sticky resize', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Sélection');
  const first = sticky('Post-it A', -245, -180, 138, 104);
  const second = sticky('Post-it B', 85, -180, 196, 132);
  const locked = sticky('Post-it verrouillé', -245, 42, 138, 104, { locked: true });
  const rect = { id: randomUUID(), type: 'rect', x: 85, y: 42, w: 196, h: 132, text: 'Rectangle' };
  const board = await importedBoard(page, [first, second, locked, rect]);
  const canvas = await openBoard(page, board);
  const initial = await scene(page, board);
  for (const other of [rect, locked]) {
    await selectPair(page, canvas, first, other);
    await hoverGrip(page, canvas, first, false);
    await expect(canvas).toHaveCSS('cursor', 'default');
    await hoverGrip(page, canvas, first, true);
    await expect(canvas).toHaveCSS('cursor', 'default');
  }

  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1360, height: 860 } });
  try {
    const reader = await readerContext.newPage();
    const address = await registerByApi(reader, 'Benoît Lecture');
    await grantByApi(page, board, address, 'viewer');
    const readerCanvas = await openBoard(reader, board);
    await expect(reader.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    await selectPair(reader, readerCanvas, first, second);
    const grip = await hoverGrip(reader, readerCanvas, second, false);
    await expect(readerCanvas).toHaveCSS('cursor', 'default');
    await drag(reader, grip, { x: 25, y: -17 });
    expect((await scene(page, board)).revision).toBe(initial.revision);
    await expectGeometry(page, board, first, second, locked, rect);
  } finally { await readerContext.close(); }
});

test('a west grip stops at the smallest note and preserves both opposite edges after reload', async ({ page }) => {
  await registerByApi(page, 'Anne Ancrage');
  const first = sticky('Note étroite', -218, -140, 62, 89);
  const second = sticky('Note large', 66, -124, 170, 114);
  const board = await importedBoard(page, [first, second]);
  const opened = page.waitForEvent('websocket', { predicate: socket => new URL(socket.url()).pathname === `/api/boards/${board}/live` });
  const canvas = await openBoard(page, board);
  const socket = await opened;
  const edits = [];
  socket.on('framesent', ({ payload }) => {
    const frame = JSON.parse(String(payload));
    if (frame.type === 'op' || frame.type === 'op-batch') edits.push(frame);
  });
  await selectPair(page, canvas, first, second);
  const grip = await screenPoint(canvas, { x: second.x - 5, y: second.y + second.h / 2 });
  await page.mouse.move(grip.x, grip.y);
  await expect(canvas).toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down();
  try {
    await page.mouse.move(grip.x + 82, grip.y, { steps: 4 });
    expect(edits).toHaveLength(0);
    await expectGeometry(page, board, first, second);
  } finally { await page.mouse.up(); }
  const shrink = object => ({ ...object, x: object.x + 46, w: object.w - 46 });
  await expectGeometry(page, board, shrink(first), shrink(second));
  // The HTTP snapshot may arrive before Playwright delivers the WebSocket frame event.
  await expect.poll(() => edits.map(frame => [frame.type, frame.operations?.length])).toEqual([['op-batch', 2]]);
  const reopened = await openBoard(page, board);
  await expectPeerGeometry(page, reopened, shrink(first));
  await expectPeerGeometry(page, reopened, shrink(second));
});

test('the first frame after release keeps both previews while the server response is pending', async ({ page }) => {
  await registerByApi(page, 'Anne Aperçu');
  const fill = '#76c7a2';
  const first = sticky('Premier', -230, -145, 110, 92, { fill });
  const second = sticky('Second', 55, -121, 165, 104, { fill });
  const board = await importedBoard(page, [first, second]);
  let releaseBatch;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${board}/live`, route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const { type } = JSON.parse(String(message));
      if (type === 'op-batch' && !releaseBatch) releaseBatch = () => server.send(message);
      else server.send(message);
    });
  });
  const canvas = await openBoard(page, board);
  await selectPair(page, canvas, first, second);
  const grip = await hoverGrip(page, canvas, second, false);
  await expect(canvas).toHaveCSS('cursor', 'ew-resize');
  await canvas.evaluate((surface, points) => {
    const readInk = () => {
      const box = surface.getBoundingClientRect();
      const scale = surface.width / box.width;
      const context = surface.getContext('2d');
      return points.map(({ x, y }) => Array.from(context.getImageData(
        Math.round((box.width / 2 + x) * scale), Math.round((box.height / 2 + y) * scale), 1, 1,
      ).data).slice(0, 3));
    };
    window.__stickyResizeSample = readInk;
    window.__stickyResizeReleased = new Promise(resolve => {
      window.addEventListener('pointerup', () => requestAnimationFrame(() => resolve(readInk())), { once: true });
    });
  }, [first, second].map(note => ({ x: note.x + note.w + 25, y: note.y + 16 })));
  const paper = [[118, 199, 162], [118, 199, 162]];
  await page.mouse.down();
  try {
    await page.mouse.move(grip.x + 48, grip.y, { steps: 4 });
    await expect.poll(() => page.evaluate(() => window.__stickyResizeSample())).toEqual(paper);
  } finally { await page.mouse.up(); }
  const released = await page.evaluate(() => window.__stickyResizeReleased);
  await expect.poll(() => typeof releaseBatch).toBe('function');
  await expectGeometry(page, board, first, second);
  expect(released).toEqual(paper);
  releaseBatch();
  await expectGeometry(page, board, withDelta(first, 48, 0), withDelta(second, 48, 0));
});
