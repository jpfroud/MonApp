import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, openBoardSearch, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

function observeScene() {
  const prototype = CanvasRenderingContext2D.prototype;
  const clear = prototype.clearRect;
  const draw = prototype.drawImage;
  const increment = (dataset, key, amount = 1) => { dataset[key] = String(Number(dataset[key] ?? 0) + amount); };
  prototype.clearRect = function (...args) {
    const result = Reflect.apply(clear, this, args);
    const { dataset, width, height } = this.canvas;
    if (dataset.testid === 'board-canvas') {
      const [x, y, w, h] = args;
      const matrix = this.getTransform();
      const left = x * matrix.a + matrix.e;
      const top = y * matrix.d + matrix.f;
      const right = left + w * matrix.a;
      const bottom = top + h * matrix.d;
      increment(dataset, 'scenePaints');
      if (left <= 1 && top <= 1 && right >= width - 1 && bottom >= height - 1) {
        increment(dataset, 'sceneFullClears');
      } else {
        const clearedWidth = Math.max(0, Math.min(width, right) - Math.max(0, left));
        const clearedHeight = Math.max(0, Math.min(height, bottom) - Math.max(0, top));
        increment(dataset, 'scenePartialClears');
        increment(dataset, 'scenePartialPixels', Math.round(clearedWidth * clearedHeight));
      }
    }
    return result;
  };
  prototype.drawImage = function (...args) {
    const result = Reflect.apply(draw, this, args);
    if (this.canvas.dataset.testid === 'board-canvas' && args[0] instanceof HTMLCanvasElement) {
      increment(this.canvas.dataset, 'sceneTileDraws');
    }
    return result;
  };
}

async function nextPaintOpportunity(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

function pixelsAtWorldOrigin(canvas, y = 0) {
  return canvas.evaluate((element, offset) => {
    const ratio = element.height / element.clientHeight;
    const x = Math.floor(element.width / 2);
    const y = Math.floor(element.height / 2 + offset * ratio);
    return Array.from(element.getContext('2d').getImageData(x, y, 1, 1).data);
  }, y);
}

test('offscreen edits update the outline without repainting and visible movement still paints', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    await reader.addInitScript(observeScene);
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Édition'), registerByApi(reader, 'Lou Lecture')]);
    const note = { id: randomUUID(), type: 'sticky', x: 4000, y: -55, w: 130, h: 115, text: 'Note hors champ', fill: '#1cb48c' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Dessin hors champ', objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const boardPath = `/api/boards/${board.id}`;
    expect((await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    const commit = async operation => {
      const op = { ...operation, id: randomUUID() };
      writer.send({ type: 'op', draftScope: snapshot.draftScope, op });
      const committed = await writer.next(message => message.type === 'op' && message.op.id === op.id);
      expect(committed.revision).toBeGreaterThan(snapshot.revision);
    };
    const patchNote = patch => commit({ kind: 'update', objectId: note.id, patch });

    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await openBoardSearch(reader);
    const outline = reader.locator('.outline-list');
    await expect(outline.getByText(note.text, { exact: true })).toBeVisible();
    const canvas = reader.getByTestId('board-canvas');
    await expect(canvas).toHaveAttribute('data-scene-paints', /^[1-9][0-9]*$/);
    await nextPaintOpportunity(reader);
    // Sample the note surface above its label across system fonts.
    const sampleY = note.y + 12;
    const emptyPixel = await pixelsAtWorldOrigin(canvas, sampleY);
    const paintCount = await canvas.getAttribute('data-scene-paints');

    const movedFar = 'La note reste au loin';
    await patchNote({ x: 4200, text: movedFar });
    await expect(outline.getByText(movedFar, { exact: true })).toBeVisible();
    await nextPaintOpportunity(reader);
    expect(await canvas.getAttribute('data-scene-paints')).toBe(paintCount);

    await patchNote({ x: -65 });
    await expect.poll(() => pixelsAtWorldOrigin(canvas, sampleY)).toEqual([28, 180, 140, 255]);
    await patchNote({ x: -4200 });
    await expect.poll(() => pixelsAtWorldOrigin(canvas, sampleY)).toEqual(emptyPixel);

    const left = { id: randomUUID(), type: 'rect', x: -1900, y: -40, w: 80, h: 80 };
    const right = { ...left, id: randomUUID(), x: 1900 };
    const connector = { id: randomUUID(), type: 'connector', x: -1820, y: 0, w: 3720, h: 0,
      fromId: left.id, toId: right.id, strokeWidth: 12, stroke: '#f21840' };
    for (const object of [left, right, connector]) await commit({ kind: 'create', object });
    await expect.poll(() => pixelsAtWorldOrigin(canvas)).toEqual([242, 24, 64, 255]);
    await commit({ kind: 'update', objectId: left.id, patch: { y: 600 } });
    await expect.poll(() => pixelsAtWorldOrigin(canvas)).not.toEqual([242, 24, 64, 255]);
  } finally {
    await Promise.all([writer?.close(), readerContext.close()]);
  }
});

function sceneStats(canvas) {
  return canvas.evaluate(element => ({
    full: Number(element.dataset.sceneFullClears ?? 0),
    partial: Number(element.dataset.scenePartialClears ?? 0),
    partialPixels: Number(element.dataset.scenePartialPixels ?? 0),
    tileDraws: Number(element.dataset.sceneTileDraws ?? 0),
    width: element.width, height: element.height, cssWidth: element.clientWidth, cssHeight: element.clientHeight,
    ratio: Math.min(window.devicePixelRatio || 1, 2),
  }));
}

function scenePixels(canvas, view, points) {
  return canvas.evaluate((element, { view, points }) => {
    const context = element.getContext('2d');
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    return points.map(({ x, y }) => {
      const pixelX = Math.floor((element.clientWidth / 2 + (x - view.x) * view.zoom) * ratio);
      const pixelY = Math.floor((element.clientHeight / 2 + (y - view.y) * view.zoom) * ratio);
      return Array.from(context.getImageData(pixelX, pixelY, 1, 1).data);
    });
  }, { view, points });
}

function sceneDigest(canvas) {
  return canvas.evaluate(async element => {
    const { data } = element.getContext('2d').getImageData(0, 0, element.width, element.height);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  });
}

const tileSide = 1024;
const fillerTiles = [[-2, -1], [-1, -1], [0, -1], [1, 0], [-2, 0], [-1, 1], [0, 1], [1, 1]];

function overviewRectangle(fields) {
  return { id: randomUUID(), type: 'rect', shape: 'rectangle', w: 110, h: 92, ...fields };
}

function overviewFiller() {
  const fill = ['#eac654', '#72b8b1', '#8e9cd2'];
  return fillerTiles.flatMap(([col, row]) => Array.from({ length: 40 }, (_, index) => overviewRectangle({
    x: col * tileSide + 48 + (index % 8) * 112, y: row * tileSide + 75 + Math.floor(index / 8) * 130,
    w: 70, h: 79, fill: fill[index % fill.length],
  })));
}

async function closeBoardOptions(page) {
  const options = page.locator('#board-options-panel, .board-settings');
  await page.keyboard.press('Escape');
  // Échap referme d’abord le groupe ouvert.
  if (await options.isVisible()) await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
}

// Rétrécit le tableau pas à pas et relève chaque image une fois affichée.
async function narrowBoard(element) {
  const context = element.getContext('2d');
  const { activeElement } = document;
  const { parentElement: area } = element;
  const width = area.clientWidth;
  const afterPaint = () => new Promise(resolve => requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = resolve;
    port2.postMessage(null);
  }));
  const frames = [];
  for (let step = 1; step <= 30; step++) {
    area.style.width = `${width - 18 * step}px`;
    await afterPaint();
    frames.push({
      narrowed: element.clientWidth === width - 18 * step,
      drawn: context.getImageData(element.width / 2, element.height / 2, 1, 1).data[3] === 255,
      focusKept: document.activeElement === activeElement,
    });
  }
  return frames;
}

test('the board never shows an empty frame while its size changes, and its object bar keeps the focus', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await registerByApi(page, 'Nour Fenêtre');
  const objects = [-150, -50].map(x => ({ id: randomUUID(), type: 'sticky', text: 'Idée', x, y: -100, w: 200, h: 200 }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Taille du tableau', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const everyFrame = Array.from({ length: 30 }, () => ({ narrowed: true, drawn: true, focusKept: true }));
  await expect.poll(async () => (await pixelsAtWorldOrigin(canvas))[3]).toBe(255);
  expect(await canvas.evaluate(narrowBoard)).toEqual(everyFrame);

  await canvas.evaluate(element => { element.parentElement.style.width = ''; });
  await canvas.focus();
  await page.keyboard.press('ControlOrMeta+a');
  const move = page.getByRole('button', { name: 'Déplacer la sélection', exact: true });
  await move.focus();
  await expect(move).toBeFocused();
  // En dessous de 692 pixels, la barre prend toute la largeur et rétrécit avec le tableau.
  expect(await canvas.evaluate(narrowBoard)).toEqual(everyFrame);
});

test('an inter-tile live move clears only the affected overview pixels and matches a full redraw', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.25, reducedMotion: 'reduce' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    await reader.addInitScript(observeScene);
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Noa Vue d’ensemble'), registerByApi(reader, 'Lou Vue d’ensemble')]);
    const objects = overviewFiller();
    // The old tile has only the moving rectangle. At the destination it overlaps an opaque lower layer.
    const moving = overviewRectangle({ x: -812, y: 163, w: 152, h: 112, fill: '#d52c5a', opacity: 0.64, layer: 4 });
    const beneath = overviewRectangle({ x: 205, y: 142, w: 150, h: 114, fill: '#2259bb', layer: 1 });
    const witness = overviewRectangle({ x: 1210, y: -560, fill: '#1cb48c' });
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Tuiles de recette', objects: [...objects, moving, beneath, witness] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const view = { x: 17.5, y: -11.25, zoom: 0.23 };
    const boardPath = `/api/boards/${board.id}`;
    expect((await page.request.put(`${boardPath}/start-view`, { data: view })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    expect(snapshot.objects).toHaveLength(323);
    const canvas = reader.getByTestId('board-canvas');
    async function settledOverview() {
      await expect(reader.locator('#connection-status')).toContainText('En direct');
      await expect(reader.locator('.zoom-percent')).toHaveText('23%');
      await expect.poll(async () => (await sceneStats(canvas)).tileDraws).toBeGreaterThan(0);
      await nextPaintOpportunity(reader);
    }

    await reader.goto(`/?board=${board.id}`);
    await settledOverview();
    const points = [{ x: -744, y: 215 }, { x: 298, y: 211 }, { x: 1262, y: -519 }];
    const beforePixels = await scenePixels(canvas, view, points);
    expect(beforePixels[0][0]).toBeGreaterThan(beforePixels[0][1] + 90);
    expect(beforePixels[1]).toEqual([34, 89, 187, 255]);
    expect(beforePixels[2]).toEqual([28, 180, 140, 255]);
    const baseline = await sceneStats(canvas);
    if (testInfo.project.name === 'chromium') expect(baseline.ratio).toBeCloseTo(1.25, 2);
    expect(baseline.width).toBe(Math.round(baseline.cssWidth * baseline.ratio));
    expect(baseline.height).toBe(Math.round(baseline.cssHeight * baseline.ratio));

    const move = { kind: 'update', id: randomUUID(), objectId: moving.id, patch: { x: 240, y: 172 } };
    writer.send({ type: 'op', draftScope: snapshot.draftScope, op: move });
    const receipt = await writer.next(message => message.op?.id === move.id || message.opId === move.id);
    expect(receipt.type).toBe('op');
    expect(receipt.revision).toBeGreaterThan(snapshot.revision);
    await expect.poll(async () => (await scenePixels(canvas, view, points))[1]).not.toEqual(beforePixels[1]);
    await nextPaintOpportunity(reader);
    const after = await sceneStats(canvas);
    const afterPixels = await scenePixels(canvas, view, points);
    expect(after.full).toBe(baseline.full);
    expect(after.partial).toBeGreaterThan(baseline.partial);
    expect(after.tileDraws).toBeGreaterThan(baseline.tileDraws);
    const area = after.partialPixels - baseline.partialPixels;
    expect(area).toBeGreaterThan(0);
    expect(area).toBeLessThan(after.width * after.height);
    expect(afterPixels[0]).not.toEqual(beforePixels[0]);
    expect(afterPixels[0][3]).toBeLessThan(beforePixels[0][3]);
    for (const [channel, expected] of [149, 60, 125, 255].entries()) {
      expect(Math.abs(afterPixels[1][channel] - expected)).toBeLessThanOrEqual(3);
    }
    expect(afterPixels[2]).toEqual(beforePixels[2]);
    const partialDigest = await sceneDigest(canvas);

    await reader.reload();
    await settledOverview();
    const reference = await sceneStats(canvas);
    expect(reference.full).toBeGreaterThan(0);
    expect([reference.width, reference.height, reference.ratio]).toEqual([after.width, after.height, after.ratio]);
    const fullDigest = await sceneDigest(canvas);
    expect(fullDigest).toBe(partialDigest);

    await reader.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(reader, 'Affichage');
    const grid = reader.getByRole('button', { name: 'Afficher la grille', exact: true });
    await expect(grid).toHaveAttribute('aria-pressed', 'true');
    await grid.click();
    await expect(grid).toHaveAttribute('aria-pressed', 'false');
    await closeBoardOptions(reader);
    await expect.poll(async () => (await sceneStats(canvas)).full).toBeGreaterThan(reference.full);
    await nextPaintOpportunity(reader);
    expect(await sceneDigest(canvas)).not.toBe(fullDigest);
    const gridChange = await sceneStats(canvas);
    await reader.getByRole('button', { name: 'Augmenter le zoom', exact: true }).click();
    await expect(reader.locator('.zoom-percent')).toHaveText('28%');
    await expect.poll(async () => (await sceneStats(canvas)).full).toBeGreaterThan(gridChange.full);
  } finally {
    await Promise.all([writer?.close(), readerContext.close()]);
  }
});

test('a selected inter-tile move clears the old outline and handles beyond the tile edge', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.25, reducedMotion: 'reduce' });
  let writer;
  try {
    const editor = await context.newPage();
    await editor.addInitScript(observeScene);
    await registerByApi(editor, 'Camille Sélection');
    const moving = overviewRectangle({ x: -812, y: 12, w: 152, h: 112, fill: '#d52c5a', opacity: 0.64, layer: 4 });
    const beneath = overviewRectangle({ x: 205, y: 0, w: 195, h: 114, fill: '#2259bb', layer: 1 });
    const witness = overviewRectangle({ x: 1210, y: -560, fill: '#1cb48c' });
    const imported = await editor.request.post('/api/boards/import', {
      data: { name: 'Sélection au bord des tuiles', objects: [...overviewFiller(), beneath, witness, moving] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const view = { x: 17.5, y: -11.25, zoom: 0.23 };
    expect((await editor.request.put(`/api/boards/${board.id}/start-view`, { data: view })).status()).toBe(200);
    const session = (await context.cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');

    await editor.goto(`/?board=${board.id}`);
    await expect(editor.locator('#connection-status')).toHaveText('En direct');
    await expect(editor.locator('.zoom-percent')).toHaveText('23%');
    const canvas = editor.getByTestId('board-canvas');
    await expect.poll(async () => (await sceneStats(canvas)).tileDraws).toBeGreaterThan(0);
    const surface = await sceneStats(canvas);
    await canvas.click({ position: {
      x: surface.cssWidth / 2 + (moving.x + moving.w / 2 - view.x) * view.zoom,
      y: surface.cssHeight / 2 + (moving.y + moving.h / 2 - view.y) * view.zoom,
    } });
    const position = (await showObjectProperties(editor)).getByRole('spinbutton', { name: 'Position horizontale' });
    await expect(position).toHaveValue(String(moving.x));
    await nextPaintOpportunity(editor);
    const baseline = await sceneStats(canvas);

    const destination = 240;
    // The outline crosses y=0 even though both object bounds lie below that tile edge.
    const outlineY = moving.y - 5 / view.zoom;
    const points = [{ x: moving.x + moving.w / 2, y: outlineY }, { x: destination + moving.w / 2, y: outlineY },
      { x: witness.x + witness.w / 2, y: witness.y + witness.h / 2 }];
    const before = await scenePixels(canvas, view, points);
    expect(before[0][2]).toBeGreaterThan(before[0][0] + 60);
    expect(before[2]).toEqual([28, 180, 140, 255]);

    async function updateSelection(patch) {
      const op = { kind: 'update', id: randomUUID(), objectId: moving.id, patch };
      writer.send({ type: 'op', draftScope: snapshot.draftScope, op });
      const receipt = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(receipt.type).toBe('op');
    }
    await updateSelection({ x: destination });
    await expect(position).toHaveValue(String(destination));
    await expect.poll(async () => (await sceneStats(canvas)).partial).toBeGreaterThan(baseline.partial);
    await nextPaintOpportunity(editor);
    const after = await sceneStats(canvas);
    const pixels = await scenePixels(canvas, view, points);
    expect(after.full).toBe(baseline.full);
    expect(after.partialPixels - baseline.partialPixels).toBeLessThan(after.width * after.height / 2);
    expect(pixels[0]).not.toEqual(before[0]);
    expect(pixels[1][2]).toBeGreaterThan(pixels[1][0] + 60);
    expect(pixels[2]).toEqual(before[2]);
    const partial = await sceneDigest(canvas);

    // Redraw at the exact same camera without losing selection or its handles.
    const options = editor.getByRole('button', { name: 'Options du tableau', exact: true });
    let full = after.full;
    const grid = editor.getByRole('button', { name: 'Afficher la grille', exact: true });
    await options.click();
    await showBoardOptionsGroup(editor, 'Affichage');
    for (const shown of ['false', 'true']) {
      await grid.click();
      await expect(grid).toHaveAttribute('aria-pressed', shown);
      await expect.poll(async () => (await sceneStats(canvas)).full).toBeGreaterThan(full);
      full = (await sceneStats(canvas)).full;
    }
    await nextPaintOpportunity(editor);
    await expect(position).toHaveValue(String(destination));
    expect(await sceneDigest(canvas)).toBe(partial);

    await updateSelection({ x: destination + 12, fill: '#fe8626' });
    await expect(position).toHaveValue(String(destination + 12));
    await expect.poll(async () => (await sceneStats(canvas)).full).toBeGreaterThan(full);
  } finally {
    await Promise.all([writer?.close(), context.close()]);
  }
});
