import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openFacilitation, registerByApi } from './support.mjs';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
const button = (where, name) => where.getByRole('button', { name, exact: true });

async function watchDrops(page, path, writes) {
  let view;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const command = JSON.parse(String(payload));
      if (command.type === 'view') view = command.view;
      if (writes && command.type.startsWith('op')) writes.push(command);
    });
  });
  await page.addInitScript(() => {
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    const decode = HTMLImageElement.prototype.decode;
    window.__testDropDecodes = 0;
    window.__testPendingDrops = new Set();
    URL.createObjectURL = function (file) {
      const url = create.call(URL, file);
      if (file instanceof File && file.name.startsWith('recette-depot-')) {
        window.__testDropDecodes += 1;
        window.__testPendingDrops.add(url);
      }
      return url;
    };
    URL.revokeObjectURL = function (url) {
      window.__testPendingDrops.delete(url);
      return revoke.call(URL, url);
    };
    HTMLImageElement.prototype.decode = async function () {
      if (window.__testHoldNextDrop && window.__testPendingDrops.has(this.src)) {
        window.__testHoldNextDrop = false;
        await new Promise(resolve => { window.__testReleaseDrop = resolve; });
      }
      return decode.call(this);
    };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return () => view;
}

async function board(owner, name, view, objects) {
  const marker = { id: randomUUID(), type: 'sticky', text: 'Repère de départ', x: -76, y: -59, w: 152, h: 118 };
  const imported = await owner.request.post('/api/boards/import', { data: { name, objects: objects ?? [marker] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = '/api/boards/' + id;
  expect((await owner.request.put(path + '/start-view', { data: view })).status()).toBe(200);
  async function scene() {
    const response = await owner.request.get(path);
    expect(response.status()).toBe(200);
    const { revision, objects, draftScope } = await response.json();
    return { revision, objects, draftScope };
  }
  return { id, path, url: '/?board=' + id, scene };
}

async function open(page, url, view) {
  await page.goto(url);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(view).toBeTruthy();
  return page.getByTestId('board-canvas');
}

async function drag(canvas, type, kind, fraction) {
  return canvas.evaluate(async (surface, payload) => {
    const dataTransfer = new DataTransfer();
    const pngBytes = Uint8Array.from(atob(payload.png), character => character.charCodeAt(0));
    function generatedImage(name, w, h, mime) {
      const sample = document.createElement('canvas');
      sample.width = w;
      sample.height = h;
      const context = sample.getContext('2d');
      context.fillStyle = '#4580A0';
      context.fillRect(0, 0, w, h);
      const encoded = sample.toDataURL(mime).split(',')[1];
      const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
      dataTransfer.items.add(new File([bytes], name, { type: mime }));
    }
    function addPng(bytes, suffix) {
      dataTransfer.items.add(new File([bytes], 'recette-depot-' + suffix + '.png', { type: 'image/png' }));
    }
    if (payload.kind === 'urls') {
      dataTransfer.setData('text/uri-list', 'https://example.test/illustration.png');
      dataTransfer.setData('text/html', '<img src="https://example.test/illustration.png">');
      dataTransfer.setData('text/plain', 'https://example.test/illustration.png');
    } else {
      const content = payload.kind === 'oversize' ? new Uint8Array(12 * 1024 * 1024 + 1)
        : payload.kind === 'totalOversize' ? new Uint8Array(6 * 1024 * 1024 + 1) : pngBytes;
      addPng(content, 'a');
      if (payload.kind === 'batch') {
        generatedImage('recette-depot-b.jpg', 64, 30, 'image/jpeg');
        generatedImage('recette-depot-c.png', 24, 40, 'image/png');
      }
      if (payload.kind === 'corrupt') addPng(new Uint8Array([0x42, 0x41, 0x44]), 'corrompue');
      if (payload.kind === 'totalOversize') addPng(content, 'b');
      if (payload.kind === 'mixed') dataTransfer.items.add(new File(['%PDF-1.4'], 'recette-depot-note.pdf', { type: 'application/pdf' }));
      if (payload.kind === 'tooMany') {
        for (let index = 1; index < 7; index += 1) addPng(pngBytes, String(index));
      }
    }
    if (payload.type === 'dragover') {
      Object.defineProperty(dataTransfer, 'files', { value: new DataTransfer().files });
      for (const item of dataTransfer.items) Object.defineProperty(item, 'getAsFile', { value: () => null });
    }
    const box = surface.getBoundingClientRect();
    const position = { x: Math.round(box.width * payload.fraction.x), y: Math.round(box.height * payload.fraction.y) };
    const clientX = box.x + position.x;
    const clientY = box.y + position.y;
    const event = new DragEvent(payload.type, { dataTransfer, bubbles: true, cancelable: true, clientX, clientY });
    const beforeDecode = window.__testDropDecodes;
    surface.dispatchEvent(event);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      handled: event.defaultPrevented, decodes: window.__testDropDecodes - beforeDecode, local: position,
      viewport: { width: box.width, height: box.height },
    };
  }, { type, kind, fraction, png });
}

function worldPoint(view, { local, viewport }) {
  return { x: view.x + (local.x - viewport.width / 2) / view.zoom,
    y: view.y + (local.y - viewport.height / 2) / view.zoom };
}

test('drops a local image at the pointer under a displaced zoom and saves one undoable creation', async ({ page }) => {
  await registerByApi(page, 'Anne Dépôt direct');
  const startView = { x: 310, y: -235, zoom: 1.65 };
  const fixture = await board(page, 'Image déposée sous le pointeur', startView);
  const view = await watchDrops(page, fixture.path);
  const canvas = await open(page, fixture.url, view);
  await expect.poll(view).toMatchObject(startView);
  const before = await fixture.scene();
  const fraction = { x: 0.67, y: 0.57 };
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await expect(undo).toBeDisabled();

  const hover = await drag(canvas, 'dragover', 'image', fraction);
  expect(hover.handled).toBe(true);
  expect(hover.decodes).toBe(0);
  expect(await fixture.scene()).toEqual(before);
  const camera = view();
  const drop = await drag(canvas, 'drop', 'image', fraction);
  expect(drop.handled).toBe(true);
  expect(drop.decodes).toBe(1);
  const center = worldPoint(camera, drop);
  await expect.poll(async () => (await fixture.scene()).revision).toBe(before.revision + 1);
  const confirmed = await fixture.scene();
  const [image] = confirmed.objects.filter(object => object.type === 'image');
  expect(confirmed.objects).toHaveLength(before.objects.length + 1);
  expect(image).toMatchObject({ type: 'image', w: 20, h: 20, url: expect.stringMatching(/^data:image\//u) });
  expect(image.x + image.w / 2).toBeCloseTo(center.x, 0);
  expect(image.y + image.h / 2).toBeCloseTo(center.y, 0);

  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(fixture.scene).toEqual({ ...before, revision: confirmed.revision + 1 });
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect.poll(fixture.scene).toEqual({ ...confirmed, revision: confirmed.revision + 2 });
});

test('drops a batch of images as one centered, non-overlapping and undoable group', async ({ page }) => {
  await registerByApi(page, 'Anne Dépôt en lot');
  const startView = { x: 310, y: -235, zoom: 1.65 };
  const fixture = await board(page, 'Déposer plusieurs images sous le pointeur', startView);
  const writes = [];
  const view = await watchDrops(page, fixture.path, writes);
  const canvas = await open(page, fixture.url, view);
  await expect.poll(view).toMatchObject(startView);
  const before = await fixture.scene();
  const fraction = { x: 0.72, y: 0.60 };
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
  await expect(undo).toBeDisabled();

  const hover = await drag(canvas, 'dragover', 'batch', fraction);
  expect(hover.handled).toBe(true);
  expect(hover.decodes).toBe(0);
  expect(writes).toEqual([]);
  expect(await fixture.scene()).toEqual(before);

  const corrupt = await drag(canvas, 'drop', 'corrupt', fraction);
  expect(corrupt.handled).toBe(true);
  expect(corrupt.decodes).toBeGreaterThanOrEqual(1);
  await expect.poll(() => page.evaluate(() => window.__testPendingDrops.size)).toBe(0);
  expect(await fixture.scene()).toEqual(before);
  expect(writes).toEqual([]);
  await expect(undo).toBeDisabled();

  const camera = view();
  const drop = await drag(canvas, 'drop', 'batch', fraction);
  expect(drop.handled).toBe(true);
  const center = worldPoint(camera, drop);
  await expect.poll(async () => (await fixture.scene()).revision).toBe(before.revision + 3);
  const added = await fixture.scene();
  expect(added.objects).toHaveLength(before.objects.length + 3);
  expect(added.objects.slice(0, before.objects.length)).toEqual(before.objects);
  const images = added.objects.slice(before.objects.length);
  expect(images).toMatchObject([
    { type: 'image', w: 20, h: 20 }, { type: 'image', w: 64, h: 30 }, { type: 'image', w: 24, h: 40 },
  ]);
  expect(await page.evaluate(() => window.__testDropDecodes)).toBeGreaterThanOrEqual(4);
  const left = Math.min(...images.map(({ x }) => x));
  const top = Math.min(...images.map(({ y }) => y));
  const right = Math.max(...images.map(({ x, w }) => x + w));
  const bottom = Math.max(...images.map(({ y, h }) => y + h));
  expect((left + right) / 2).toBeCloseTo(center.x, 0);
  expect((top + bottom) / 2).toBeCloseTo(center.y, 0);
  for (const [index, a] of images.entries()) {
    expect(a.url).toMatch(/^data:image\//u);
    for (const b of images.slice(index + 1)) {
      const intersects = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(intersects).toBe(false);
    }
  }

  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(fixture.scene).toEqual({ ...before, revision: added.revision + 3 });
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect.poll(async () => (await fixture.scene()).revision).toBe(added.revision + 6);
  const restored = await fixture.scene();
  expect(restored.objects.slice(0, before.objects.length)).toEqual(before.objects);
  const redone = restored.objects.slice(before.objects.length);
  const appearance = ({ type, x, y, w, h, url }) => ({ type, x, y, w, h, url });
  expect(redone.map(appearance)).toEqual(images.map(appearance));
  const imageIds = images.map(({ id }) => id).sort();
  const redoneIds = redone.map(({ id }) => id).sort();
  // Le navigateur peut signaler l’envoi après la réponse du serveur.
  await expect.poll(() => writes.length).toBe(3);
  for (const [index, request] of writes.entries()) {
    expect(request.type).toBe(index === 1 ? 'op-batch-delete' : 'op-batch-create');
    expect(request.operations.map(op => op.object?.id ?? op.objectId).sort()).toEqual(index === 2 ? redoneIds : imageIds);
    expect(request.operations.map(op => op.kind)).toEqual(Array(3).fill(index === 1 ? 'delete' : 'create'));
  }
});

test('rejects unsupported, unauthorized and out of bounds drops without decoding or writing', async ({ page: owner, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  const readerContext = await browser.newContext({ baseURL });
  try {
    const [editor, reader] = await Promise.all([editorContext.newPage(), readerContext.newPage()]);
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(owner, 'Sacha Droits'), registerByApi(editor, 'Jo Atelier'), registerByApi(reader, 'Camille Lecture'),
    ]);
    const fixture = await board(owner, 'Dépôts filtrés', { x: 0, y: 0, zoom: 1 });
    await Promise.all([grantByApi(owner, fixture.id, editorEmail, 'editor'), grantByApi(owner, fixture.id, readerEmail, 'viewer')]);
    const initial = await fixture.scene();
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-MonApp-Account': user.id };
    const width = 460;
    const bounded = await owner.request.patch(fixture.path + '/appearance/canvas-bounds', {
      headers, data: { draftScope: initial.draftScope, expectedVersion: 0, bounds: { width, height: 620 } },
    });
    expect(bounded.status()).toBe(200);
    const workshop = await owner.request.patch(fixture.path + '/workshop/tools', {
      headers, data: { draftScope: initial.draftScope, expectedVersion: 0, active: true, images: false, drawing: true },
    });
    expect(workshop.status()).toBe(200);
    const before = await fixture.scene();
    let editorTools;
    editor.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== fixture.path + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(String(payload));
        if (event.type === 'workshop-tools') editorTools = event.workshopTools;
      });
    });
    const pages = [owner, editor, reader];
    const cameras = await Promise.all(pages.map(page => watchDrops(page, fixture.path)));
    const [ownerCanvas, editorCanvas, readerCanvas] = await Promise.all(pages.map((page, index) => open(page, fixture.url, cameras[index])));

    const center = { x: 0.5, y: 0.5 };
    for (const kind of ['tooMany', 'mixed', 'oversize', 'totalOversize']) {
      const result = await drag(ownerCanvas, 'drop', kind, center);
      expect(result.handled).toBe(true);
      expect(result.decodes).toBe(0);
      expect(await fixture.scene()).toEqual(before);
    }
    for (const canvas of [readerCanvas, editorCanvas]) {
      const result = await drag(canvas, 'drop', 'image', center);
      expect(result.handled).toBe(true);
      expect(result.decodes).toBe(0);
    }
    // Une adresse lâchée devient une carte (lot 23), mais ni pour un lecteur, ni hors du tableau.
    expect((await drag(readerCanvas, 'drop', 'urls', center)).handled).toBe(true);
    expect((await drag(ownerCanvas, 'drop', 'urls', { x: 0.92, y: 0.47 })).handled).toBe(true);
    const outside = await drag(ownerCanvas, 'drop', 'image', { x: 0.92, y: 0.47 });
    expect(worldPoint(cameras[0](), outside).x).toBeGreaterThan(width / 2);
    expect(outside.handled).toBe(true);
    expect(outside.decodes).toBe(0);

    const camera = cameras[0]();
    const edgeX = (outside.viewport.width / 2 + (width / 2 - 5 - camera.x) * camera.zoom) / outside.viewport.width;
    const crossing = await drag(ownerCanvas, 'drop', 'image', { x: edgeX, y: 0.47 });
    const crossingCenter = worldPoint(camera, crossing);
    expect(crossingCenter.x).toBeLessThan(width / 2);
    expect(crossingCenter.x + 10).toBeGreaterThan(width / 2);
    expect(crossing.handled).toBe(true);
    expect(crossing.decodes).toBe(1);
    await expect(owner.getByText('L’image doit tenir entièrement dans le canevas.', { exact: true })).toBeVisible();
    await expect.poll(() => owner.evaluate(() => window.__testPendingDrops.size)).toBe(0);

    const groupedCrossing = await drag(ownerCanvas, 'drop', 'batch', { x: edgeX, y: 0.47 });
    expect(groupedCrossing.handled).toBe(true);
    expect(groupedCrossing.decodes).toBeGreaterThanOrEqual(1);
    await expect(owner.getByText('Toutes les images doivent tenir dans le canevas. Déposez-les plus près du centre.', { exact: true })).toBeVisible();
    await expect.poll(() => owner.evaluate(() => window.__testPendingDrops.size)).toBe(0);
    await expect(button(owner, 'Annuler (Ctrl+Z)')).toBeDisabled();
    await expect(button(editor, 'Annuler (Ctrl+Z)')).toBeDisabled();
    expect(await fixture.scene()).toEqual(before);

    const allowImages = (expectedVersion, images) => owner.request.patch(fixture.path + '/workshop/tools', {
      headers, data: { draftScope: initial.draftScope, expectedVersion, active: true, images, drawing: true },
    });
    expect((await allowImages(1, true)).status()).toBe(200);
    await expect.poll(() => editorTools?.images).toBe(true);
    await editor.evaluate(() => { window.__testHoldNextDrop = true; });
    try {
      const held = await drag(editorCanvas, 'drop', 'batch', center);
      expect(held.handled).toBe(true);
      expect(held.decodes).toBeGreaterThanOrEqual(1);
      await expect.poll(() => editor.evaluate(() => typeof window.__testReleaseDrop)).toBe('function');
      const competing = await drag(editorCanvas, 'drop', 'image', { x: 0.53, y: 0.52 });
      expect(competing.handled).toBe(true);
      expect(competing.decodes).toBe(0);
      expect((await allowImages(2, false)).status()).toBe(200);
      await expect.poll(() => editorTools?.images).toBe(false);
    } finally { await editor.evaluate(() => window.__testReleaseDrop?.()); }
    await expect.poll(() => editor.evaluate(() => window.__testPendingDrops.size)).toBe(0);
    await expect(button(editor, 'Annuler (Ctrl+Z)')).toBeDisabled();
    expect(await fixture.scene()).toEqual(before);

    // Au milieu, le propriétaire pose une seule carte : l’image du site n’est ni lue, ni copiée.
    const address = await drag(ownerCanvas, 'drop', 'urls', center);
    expect(address).toMatchObject({ handled: true, decodes: 0 });
    await expect.poll(async () => (await fixture.scene()).objects).toEqual([
      ...before.objects,
      expect.objectContaining({ type: 'rect', text: 'Illustration.png\nexample.test', linkUrl: 'https://example.test/illustration.png' }),
    ]);
  } finally { await Promise.all([editorContext.close(), readerContext.close()]); }
});

test('attaches a drop inside the assigned workshop frame and refuses a partial crossing', async ({ page: owner, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const editorName = 'Lina Atelier';
    const [, editorEmail] = await Promise.all([registerByApi(owner, 'Sacha Zones'), registerByApi(editor, editorName)]);
    const frames = [
      { id: randomUUID(), type: 'frame', text: 'Atelier Azur', x: 3400, y: 1200, w: 920, h: 610 },
      { id: randomUUID(), type: 'frame', text: 'Atelier Opale', x: 5700, y: 2200, w: 850, h: 610 },
    ];
    const [frame] = frames;
    const fixture = await board(owner, 'Dépôt dans la zone attribué', { x: 0, y: 0, zoom: 1 }, frames);
    await grantByApi(owner, fixture.id, editorEmail, 'editor');
    const [ownerView, editorView] = await Promise.all([watchDrops(owner, fixture.path), watchDrops(editor, fixture.path)]);
    const [, canvas] = await Promise.all([open(owner, fixture.url, ownerView), open(editor, fixture.url, editorView)]);
    await openFacilitation(owner, 'Groupes d’atelier');
    const dialog = owner.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const candidate of frames) await dialog.getByRole('checkbox', { name: candidate.text, exact: true }).check();
    await dialog.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await dialog.getByRole('combobox', { name: 'Groupe de ' + editorName, exact: true }).selectOption(frame.id);
    await button(dialog, 'Démarrer les groupes').click();
    await expect(editor.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();
    await expect.poll(() => editorView()?.x).toBeGreaterThan(frame.x);
    const before = await fixture.scene();
    const grouped = await drag(canvas, 'drop', 'batch', { x: 0.53, y: 0.51 });
    expect(grouped.handled).toBe(true);
    expect(grouped.decodes).toBe(0);
    expect(await fixture.scene()).toEqual(before);

    const camera = editorView();
    const result = await drag(canvas, 'drop', 'image', { x: 0.53, y: 0.51 });
    expect(result.handled).toBe(true);
    expect(result.decodes).toBe(1);
    const center = worldPoint(camera, result);
    const images = async () => (await fixture.scene()).objects.filter(({ type }) => type === 'image');
    await expect.poll(images).toHaveLength(1);
    const [image] = await images();
    expect(image).toMatchObject({ frameParentId: frame.id, w: 20, h: 20 });
    expect(image.x + image.w / 2).toBeCloseTo(center.x, 0);
    expect(image.y + image.h / 2).toBeCloseTo(center.y, 0);

    const undo = button(editor, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(images).toHaveLength(0);
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(images).toHaveLength(1);
    const [redone] = await images();
    expect(redone).toMatchObject({ frameParentId: frame.id, x: image.x, y: image.y, w: image.w, h: image.h, url: image.url });

    const currentView = editorView();
    const screen = await canvas.boundingBox();
    const edgeX = (screen.width / 2 + (frame.x + frame.w - 5 - currentView.x) * currentView.zoom) / screen.width;
    const edge = await drag(canvas, 'drop', 'image', { x: edgeX, y: 0.51 });
    const edgeCenter = worldPoint(currentView, edge);
    expect(edgeCenter.x).toBeLessThan(frame.x + frame.w);
    expect(edgeCenter.x + 10).toBeGreaterThan(frame.x + frame.w);
    expect(edge.handled).toBe(true);
    expect(edge.decodes).toBe(1);
    await expect(editor.getByText('L’image doit tenir entièrement dans la zone d’atelier.', { exact: true })).toBeVisible();
    expect(await images()).toHaveLength(1);
    expect((await fixture.scene()).revision).toBe(before.revision + 3);
    await button(dialog, 'Terminer les groupes').click();
  } finally { await editorContext.close(); }
});
