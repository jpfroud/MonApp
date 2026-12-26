import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { choosePaletteCommand, grantByApi, redoReady, registerByApi, showObjectProperties, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

/** Retient les images de la page : l’état reçu du serveur n’est plus affiché, jusqu’à `releaseFrames`. Une image demandée juste avant la fin compte aussi. */
const holdFrames = page => page.evaluate(() => {
  const schedule = window.requestAnimationFrame.bind(window);
  const delayed = [];
  window.requestAnimationFrame = callback => -delayed.push(callback);
  window.releaseFixtureFrames = () => {
    window.requestAnimationFrame = schedule;
    delayed.forEach(callback => schedule(callback));
  };
});
const releaseFrames = page => page.evaluate(() => window.releaseFixtureFrames());

test('keyboard resizing preserves the center, aspect ratio and confirmed post-it dimensions', async ({ page }) => {
  await registerByApi(page, 'Taille au clavier');
  const rectangle = { id: randomUUID(), type: 'rect', x: -210, y: -135, w: 160, h: 80, fill: '#e15a31' };
  const note = { id: randomUUID(), type: 'sticky', text: 'Note redimensionnable', x: 70, y: 30, w: 140, h: 100, color: '#f7d96c' };
  const locked = { id: randomUUID(), type: 'ellipse', locked: true, x: -210, y: 125, w: 140, h: 80, fill: '#22914b' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Redimensionnement clavier', objects: [rectangle, note, locked] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const writes = [];
  const receipts = new Set();
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' || message.type.startsWith('op-batch')) writes.push(message.type);
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'op' || message.type === 'ack') receipts.add(message.revision);
      if (message.type === 'ops') message.operations.forEach(entry => receipts.add(entry.revision));
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const select = async object => {
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width / 2 + object.x + object.w / 2, y: box.height / 2 + object.y + object.h / 2 } });
  };
  const scene = async () => {
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const read = async id => (await scene()).objects.find(object => object.id === id);
  const rectangleExpanded = () => canvas.evaluate((surface, point) => {
    const x = Math.floor((surface.clientWidth / 2 + point.x) * surface.width / surface.clientWidth);
    const y = Math.floor((surface.clientHeight / 2 + point.y) * surface.height / surface.clientHeight);
    const [red, green, blue] = surface.getContext('2d').getImageData(x, y, 1, 1).data;
    return red === 225 && green === 90 && blue === 49;
  }, { x: rectangle.x + rectangle.w + 5, y: rectangle.y + rectangle.h / 3 });
  const testSize = async (original, scale) => {
    const actual = await read(original.id);
    expect(actual.w).toBeCloseTo(original.w * scale, 4);
    expect(actual.h).toBeCloseTo(original.h * scale, 4);
    expect(actual.x + actual.w / 2).toBeCloseTo(original.x + original.w / 2, 4);
    expect(actual.y + actual.h / 2).toBeCloseTo(original.y + original.h / 2, 4);
  };

  await select(rectangle);
  const original = await scene();
  await canvas.press('Control+Alt+Shift+Equal');
  await expect.poll(async () => (await scene()).revision).toBe(original.revision + 1);
  await testSize(rectangle, 1.1);
  await expect.poll(rectangleExpanded).toBe(true);
  await holdFrames(page);
  try {
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(() => read(rectangle.id)).toMatchObject(rectangle);
    await expect.poll(() => receipts.has(original.revision + 2)).toBe(true);
    expect(await rectangleExpanded()).toBe(true);
    // La touche part de la taille confirmée, même si l’écran montre encore l’ancienne.
    const beforeStaleShortcut = writes.length;
    await canvas.press('Control+Alt+Shift+Minus');
    await expect.poll(async () => (await scene()).revision).toBe(original.revision + 3);
    expect(writes).toHaveLength(beforeStaleShortcut + 1);
    await testSize(rectangle, 1 / 1.1);
  } finally {
    await releaseFrames(page);
  }
  await expect.poll(rectangleExpanded).toBe(false);

  await select(locked);
  const beforeLocked = writes.length;
  await canvas.press('Control+Alt+Shift+Equal');
  expect(writes).toHaveLength(beforeLocked);
  expect(await read(locked.id)).toMatchObject(locked);

  await select(note);
  await canvas.press('Control+Alt+Shift+Equal');
  await expect.poll(async () => (await read(note.id)).w).toBeCloseTo(note.w * 1.1, 4);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const preference = `canevif.sticky-size.v1:${JSON.stringify([user.id, board.id])}`;
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key))?.w, preference)).toBeCloseTo(154, 4);
  await canvas.dblclick({ position: { x: 230, y: 195 } });
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await expect.poll(async () => (await scene()).objects.find(object => object.type === 'sticky' && object.id !== note.id))
    .toMatchObject({ h: expect.any(Number) });
  const created = (await scene()).objects.find(object => object.type === 'sticky' && object.id !== note.id);
  expect(created.w).toBeCloseTo(154, 4);
  expect(created.h).toBeCloseTo(110, 4);

  await page.getByTestId('canvas-text-editor').press('Escape');
  await select(rectangle);
  const { draftScope } = await scene();
  const fixed = await page.request.patch(path + '/appearance/canvas-bounds', {
    headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 360, height: 360 }, draftScope },
  });
  expect(fixed.status()).toBe(200);
  // Les dimensions partagées se lisent dans l’apparence du tableau, plus en permanence sur le canevas.
  await choosePaletteCommand(page, 'Apparence du tableau');
  const appearance = page.getByRole('dialog', { name: 'Apparence du tableau', exact: true });
  await expect(appearance.getByRole('spinbutton', { name: 'Largeur du canevas', exact: true })).toHaveValue('360');
  await expect(appearance.getByRole('spinbutton', { name: 'Hauteur du canevas', exact: true })).toHaveValue('360');
  await appearance.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(appearance).toHaveCount(0);
  const beforeBounded = writes.length;
  await canvas.press('Control+Alt+Shift+Equal');
  expect(writes).toHaveLength(beforeBounded);
  await testSize(rectangle, 1 / 1.1);
});

test('a resize key waits until the change of another person is shown', async ({ page, browser, baseURL }) => {
  const rectangle = { id: randomUUID(), type: 'rect', x: -80, y: -40, w: 160, h: 80, fill: '#e15a31' };
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Clara Taille'), registerByApi(member, 'Denis Largeur')]);
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Taille partagée', objects: [rectangle] } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, id, email, 'editor');
    await member.goto('/');
    const [writes, received] = [[], new Set()];
    page.on('websocket', socket => {
      if (!socket.url().includes('/live')) return;
      socket.on('framesent', ({ payload }) => {
        const { type } = JSON.parse(String(payload));
        if (type.startsWith('op')) writes.push(type);
      });
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        for (const { revision } of message.type === 'ops' ? message.operations : message.type === 'op' ? [message] : []) received.add(revision);
      });
    });
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
    const widened = () => canvas.evaluate((surface, x) => {
      const ratio = surface.width / surface.clientWidth;
      return [...surface.getContext('2d').getImageData(Math.floor((surface.clientWidth / 2 + x) * ratio), Math.floor((surface.clientHeight / 2 - 20) * ratio), 1, 1).data];
    }, 130);

    await holdFrames(page);
    try {
      const revision = await writeAs(member, id, { kind: 'update', objectId: rectangle.id, patch: { w: 240 } });
      await expect.poll(() => received.has(revision)).toBe(true);
      await canvas.press('Control+Alt+Shift+Equal');
      await expect(page.getByText('Attendez la synchronisation de la forme avant de la redimensionner.', { exact: true })).toBeVisible();
      expect(writes).toEqual([]);
    } finally {
      await releaseFrames(page);
    }
    await expect.poll(widened).toEqual([225, 90, 49, 255]);
    await canvas.press('Control+Alt+Shift+Equal');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].w).toBeCloseTo(264, 4);
  } finally {
    await context.close();
  }
});

test('Shift keeps free shape proportions around the opposite corner through preview, commit and undo', async ({ page }) => {
  await registerByApi(page, 'Lou Formes proportionnelles');
  const rectangle = { id: randomUUID(), type: 'rect', x: -210, y: -135, w: 160, h: 80, fill: '#e15a31' };
  const ellipse = { id: randomUUID(), type: 'ellipse', x: 70, y: 30, w: 150, h: 90, fill: '#22914b' };
  const inserted = await page.request.post('/api/boards/import', { data: { name: 'Angles fixes', objects: [rectangle, ellipse] } });
  expect(inserted.status()).toBe(201);
  const { board } = await inserted.json();
  const path = `/api/boards/${board.id}`;
  expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const screen = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
  const snapshot = async id => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { objects, revision } = await response.json();
    return { object: objects.find(object => object.id === id), revision };
  };
  const painted = ({ x, y }, color) => canvas.evaluate((surface, point) => {
    const rect = surface.getBoundingClientRect();
    const ratio = surface.width / rect.width;
    const [red, green, blue] = surface.getContext('2d').getImageData(
      Math.round((point.x - rect.left) * ratio), Math.round((point.y - rect.top) * ratio), 1, 1,
    ).data;
    return red === point.color[0] && green === point.color[1] && blue === point.color[2];
  }, { x, y, color });

  const orangeAt = screen(rectangle.x + 185, rectangle.y + 98);
  const rectCenter = screen(rectangle.x + rectangle.w / 2, rectangle.y + rectangle.h / 2);
  await expect.poll(() => painted(rectCenter, [225, 90, 49])).toBe(true);
  await page.mouse.click(rectCenter.x, rectCenter.y);
  const se = screen(rectangle.x + rectangle.w, rectangle.y + rectangle.h);
  const before = await snapshot(rectangle.id);
  await page.keyboard.down('Shift');
  await page.mouse.move(se.x, se.y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  try {
    await page.mouse.move(se.x + 80, se.y, { steps: 4 });
    await expect.poll(() => painted(orangeAt, [225, 90, 49])).toBe(true);
    expect(await snapshot(rectangle.id)).toEqual(before);
  } finally {
    await page.mouse.up();
    await page.keyboard.up('Shift');
  }
  await expect.poll(async () => (await snapshot(rectangle.id)).revision).toBe(before.revision + 1);
  const { object: proportional } = await snapshot(rectangle.id);
  expect(proportional).toMatchObject({ id: rectangle.id, x: rectangle.x, y: rectangle.y });
  expect(proportional.w).toBeCloseTo(224, 0);
  expect(proportional.w / proportional.h).toBeCloseTo(rectangle.w / rectangle.h, 8);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => snapshot(rectangle.id)).toMatchObject({ object: rectangle, revision: before.revision + 2 });
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(() => snapshot(rectangle.id)).toMatchObject({ object: proportional, revision: before.revision + 3 });
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => snapshot(rectangle.id)).toMatchObject({ object: rectangle, revision: before.revision + 4 });

  // The unmodified gesture still follows each axis independently.
  await page.mouse.click(rectCenter.x, rectCenter.y);
  await page.mouse.move(se.x, se.y);
  await page.mouse.down();
  await page.mouse.move(se.x + 80, se.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await snapshot(rectangle.id)).revision).toBe(before.revision + 5);
  const { object: unconstrained } = await snapshot(rectangle.id);
  expect(unconstrained.w).toBeCloseTo(240, 0);
  expect(unconstrained.h).toBeCloseTo(80, 0);

  const ellipseCenter = screen(ellipse.x + ellipse.w / 2, ellipse.y + ellipse.h / 2);
  await page.mouse.click(ellipseCenter.x, ellipseCenter.y);
  const nw = screen(ellipse.x, ellipse.y);
  await page.mouse.move(nw.x, nw.y);
  await page.mouse.down();
  await page.mouse.move(nw.x - 60, nw.y, { steps: 4 });
  const greenAt = screen(ellipse.x + ellipse.w / 2 - 10, ellipse.y - 9);
  expect(await painted(greenAt, [34, 145, 75])).toBe(false);
  await page.keyboard.down('Shift');
  await expect.poll(() => painted(greenAt, [34, 145, 75])).toBe(true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect(await snapshot(ellipse.id)).toMatchObject({ object: ellipse, revision: before.revision + 5 });

  await page.mouse.click(ellipseCenter.x, ellipseCenter.y);
  await page.mouse.move(nw.x, nw.y);
  await page.mouse.down();
  await page.mouse.move(nw.x - 60, nw.y, { steps: 4 });
  await page.keyboard.down('Shift');
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await snapshot(ellipse.id)).revision).toBe(before.revision + 6);
  const { object: resized } = await snapshot(ellipse.id);
  expect(resized.w).toBeGreaterThan(ellipse.w);
  expect(resized.w / resized.h).toBeCloseTo(ellipse.w / ellipse.h, 8);
  expect(resized.x + resized.w).toBeCloseTo(ellipse.x + ellipse.w, 8);
  expect(resized.y + resized.h).toBeCloseTo(ellipse.y + ellipse.h, 8);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect((await snapshot(ellipse.id)).object).toEqual(resized);
});

test('an image corner shows the resize cursor, keeps its proportions and Shift frees them', async ({ page }) => {
  await registerByApi(page, 'Anne Image');
  const image = { id: randomUUID(), type: 'image', x: -110, y: -79, w: 168, h: 96, imageAlt: 'Image de recette',
    url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==' };
  const response = await page.request.post('/api/boards/import', {
    data: { name: 'Redimensionner une image', objects: [image] },
  });
  expect(response.status()).toBe(201);
  const { board: { id } } = await response.json();
  const boardPath = '/api/boards/' + id;
  expect((await page.request.put(boardPath + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const read = async () => (await (await page.request.get(boardPath)).json()).objects[0];
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const x = box.x + box.width / 2 + image.x;
  const y = box.y + box.height / 2 + image.y;
  await page.mouse.click(x + image.w / 2, y + image.h / 2);
  await page.mouse.move(x + image.w, y + image.h);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  try { await page.mouse.move(x + image.w + 100, y + image.h + 12, { steps: 4 }); }
  finally { await page.mouse.up(); }
  await expect.poll(async () => (await read()).w).toBeGreaterThan(image.w);
  const resized = await read();
  expect(resized).toMatchObject({ x: image.x, y: image.y, url: image.url, imageAlt: image.imageAlt });
  expect(resized.w / resized.h).toBeCloseTo(image.w / image.h, 8);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(read).toEqual(image);

  await page.mouse.click(x + image.w / 2, y + image.h / 2);
  await page.mouse.move(x + image.w, y + image.h);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.keyboard.down('Shift');
  await page.mouse.down();
  try { await page.mouse.move(x + image.w + 100, y + image.h + 12, { steps: 4 }); }
  finally {
    await page.mouse.up();
    await page.keyboard.up('Shift');
  }
  await expect.poll(async () => (await read()).w).toBeCloseTo(image.w + 100, 0);
  const freed = await read();
  expect(freed).toMatchObject({ x: image.x, y: image.y });
  expect(freed.h).toBeCloseTo(image.h + 12, 0);

  // Sans bouger la souris, le curseur suit la taille : le coin la quitte, puis revient sous elle.
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await undoReady(page);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(canvas).toHaveCSS('cursor', 'default');
  await redoReady(page);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
});

test('Shift resizes a freeform frame without moving its note, which leaves the zone once it sticks out, in one undo step', async ({ page }) => {
  await registerByApi(page, 'Lou Bordure et contenu');
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone témoin', x: -200, y: -120, w: 320, h: 160 };
  const note = { id: randomUUID(), type: 'sticky', text: 'Note attachée', x: -180, y: -105, w: 90, h: 50, frameParentId: frame.id };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Zone libre', objects: [frame, note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const center = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 };
  expect((await page.request.put(path + '/start-view', { data: { ...center, zoom: 1 } })).status()).toBe(200);
  let view;
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.type === 'view') view = message.view;
  }));
  await page.goto(`/?board=${board.id}#object=${frame.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const properties = await showObjectProperties(page, 'Disposition et position');
  await expect(properties.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('320');
  await properties.getByRole('button', { name: 'Fermer le volet', exact: true }).click();
  await expect(properties).toHaveCount(0);

  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  // Le lien direct place le cadre dans l’espace laissé libre par les barres flottantes.
  await expect.poll(() => view?.zoom).toBe(1);
  const x = box.x + box.width / 2 + frame.x - view.x;
  const y = box.y + box.height / 2 + frame.y - view.y;
  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
  async function snapshot() {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects } = await response.json();
    return { revision, zone: objects.find(item => item.id === frame.id), member: objects.find(item => item.id === note.id) };
  }
  const original = await snapshot();
  await page.keyboard.down('Shift');
  await page.mouse.move(x, y);
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize');
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 4 });
  expect(await snapshot()).toEqual(original);
  await page.mouse.up();
  await page.keyboard.up('Shift');

  // Une révision pour la zone, une pour la note qui la quitte.
  await expect.poll(async () => (await snapshot()).revision).toBe(original.revision + 2);
  const resized = await snapshot();
  expect(resized.zone.w).toBeCloseTo(256, 0);
  expect(resized.zone.w / resized.zone.h).toBeCloseTo(frame.w / frame.h, 8);
  expect(resized.zone.x + resized.zone.w).toBeCloseTo(frame.x + frame.w, 8);
  expect(resized.zone.y + resized.zone.h).toBeCloseTo(frame.y + frame.h, 8);
  expect(resized.zone.x).toBeGreaterThan(note.x);
  expect(resized.member).toEqual({ ...original.member, frameParentId: null });
  await undo.click();
  await expect.poll(snapshot).toEqual({ ...original, revision: original.revision + 4 });
  await redo.click();
  await expect.poll(snapshot).toEqual({ ...resized, revision: original.revision + 6 });
});
