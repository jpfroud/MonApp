import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, openExport, expectedDownloadFilename } from './support.mjs';

const placeholder = 'Copie liée';
const sketchInk = '#23475a';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const drawingColors = { connector: '#d13678', pen: '#125c91', crossing: '#815b27' };

function frameFixture() {
  const frame = { id: randomUUID(), type: 'frame', x: 1300, y: 900, w: 540, h: 360, text: 'Zone Racine' };
  const nested = { id: randomUUID(), type: 'frame', frameParentId: frame.id, x: 1370, y: 967, w: 390, h: 230, text: 'Zone Interne' };
  const first = { id: randomUUID(), type: 'rect', frameParentId: nested.id, x: 1400, y: 1030, w: 134, h: 64, text: 'Jeton Azur' };
  const second = { id: randomUUID(), type: 'ellipse', frameParentId: nested.id, x: 1560, y: 1030, w: 145, h: 72, text: 'Jeton Nacre' };
  const free = { id: randomUUID(), type: 'sticky', x: 1324, y: 1130, w: 160, h: 92, text: 'Note Libre' };
  const outside = { id: randomUUID(), type: 'sticky', frameParentId: frame.id, x: 1892, y: 975, w: 160, h: 92, text: 'Note Hors Zone' };
  const connector = { id: randomUUID(), type: 'connector', frameParentId: nested.id, fromId: first.id, toId: second.id,
    x: 1475, y: 1060, w: 110, h: 45, points: [{ x: 0, y: 0 }, { x: 110, y: 45 }],
    stroke: drawingColors.connector, strokeWidth: 3, lineAnchors: 'outline', lineRoute: 'elbow', linePattern: 'dashed',
    lineStartArrow: 'none', lineEndArrow: 'arrow' };
  const pen = { id: randomUUID(), type: 'pen', frameParentId: nested.id,
    x: 1420, y: 1120, w: 60, h: 35, points: [{ x: 0, y: 0 }, { x: 27, y: 21 }, { x: 60, y: 35 }],
    stroke: drawingColors.pen, strokeWidth: 4 };
  const crossing = { id: randomUUID(), type: 'connector', frameParentId: frame.id, fromId: second.id, toId: outside.id,
    x: 1630, y: 1070, w: 160, h: 100, points: [{ x: 0, y: 0 }, { x: 160, y: 100 }], stroke: drawingColors.crossing };
  return { frame, nested, first, second, free, outside, connector, pen, crossing };
}

function observeFramePaint({ labels, colors }) {
  const watched = new Set(labels);
  const watchedColors = new Set(colors);
  const prototype = CanvasRenderingContext2D.prototype;
  const clear = prototype.clearRect;
  const fill = prototype.fillText;
  const save = prototype.save;
  const restore = prototype.restore;
  const begin = prototype.beginPath;
  const move = prototype.moveTo;
  const line = prototype.lineTo;
  const arc = prototype.arcTo;
  const stroke = prototype.stroke;
  const state = new WeakMap();
  prototype.clearRect = function (...args) {
    const result = Reflect.apply(clear, this, args);
    const { dataset } = this.canvas;
    if (dataset.testid === 'board-canvas') {
      state.set(this.canvas, { labels: new Map(), strokes: new Map(), path: [], textScopes: [] });
      dataset.linkedFrameLabels = '{}';
      dataset.linkedFrameStrokes = '{}';
      dataset.linkedFramePaints = String(Number(dataset.linkedFramePaints ?? 0) + 1);
    }
    return result;
  };
  function recordLabel(canvas, scene, label, position) {
    if (!watched.has(label)) return;
    scene.labels.set(label, position);
    canvas.dataset.linkedFrameLabels = JSON.stringify(Object.fromEntries(scene.labels));
  }
  prototype.save = function (...args) {
    state.get(this.canvas)?.textScopes.push([]);
    return Reflect.apply(save, this, args);
  };
  prototype.fillText = function (...args) {
    const result = Reflect.apply(fill, this, args);
    const scene = state.get(this.canvas);
    if (!scene) return result;
    const [label, x, y] = args;
    const { a, b, c, d, e, f } = this.getTransform();
    const position = [a * x + c * y + e, b * x + d * y + f];
    const scope = scene.textScopes.at(-1);
    if (scope) scope.push({ label, position });
    else recordLabel(this.canvas, scene, label, position);
    return result;
  };
  prototype.restore = function (...args) {
    const scene = state.get(this.canvas);
    const lines = scene?.textScopes.pop();
    // A wrapped label is painted within the saved drawing state for its object.
    if (lines?.length) recordLabel(this.canvas, scene, lines.map(line => line.label).join(' '), lines[0].position);
    return Reflect.apply(restore, this, args);
  };
  prototype.beginPath = function (...args) {
    const scene = state.get(this.canvas);
    if (scene) scene.path = [];
    return Reflect.apply(begin, this, args);
  };
  prototype.moveTo = function (...args) {
    state.get(this.canvas)?.path.push(args);
    return Reflect.apply(move, this, args);
  };
  prototype.lineTo = function (...args) {
    state.get(this.canvas)?.path.push(args);
    return Reflect.apply(line, this, args);
  };
  // Un angle arrondi se relève par son sommet : le trajet reste le même.
  prototype.arcTo = function (...args) {
    state.get(this.canvas)?.path.push(args.slice(0, 2));
    return Reflect.apply(arc, this, args);
  };
  prototype.stroke = function (...args) {
    const result = Reflect.apply(stroke, this, args);
    const scene = state.get(this.canvas);
    const color = this.strokeStyle;
    if (scene && watchedColors.has(color) && !scene.strokes.has(color)) {
      scene.strokes.set(color, { path: scene.path, width: Number(this.lineWidth.toFixed(6)), dash: this.getLineDash() });
      this.canvas.dataset.linkedFrameStrokes = JSON.stringify(Object.fromEntries(scene.strokes));
    }
    return result;
  };
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

function waitForProjection(page, path, matches = () => true) {
  return page.waitForResponse(response => response.status() === 200 && response.request().method() === 'GET'
    && new URL(response.url()).pathname === path && matches(response), { timeout: 16_000 });
}

async function expectFrameHeaders(response) {
  expect(await response.request().headerValue('x-canevif-projection')).toBe('compact');
  expect(await response.request().headerValue('x-canevif-frame-projection')).toBe('11');
  expect(await response.headerValue('cache-control')).toBe('no-store');
}

function previewNode(object, root, text = object.text) {
  return { type: object.type, ...(text !== undefined && { text }), x: object.x - root.x, y: object.y - root.y, w: object.w, h: object.h };
}

async function expectLabels(canvas, labels) {
  await expect.poll(async () => Object.keys(JSON.parse(await canvas.getAttribute('data-linked-frame-labels') ?? '{}')).sort(),
    { timeout: 16_000 }).toEqual([...labels].sort());
}

async function expectStrokes(canvas, strokes) {
  await expect.poll(async () => JSON.parse(await canvas.getAttribute('data-linked-frame-strokes') ?? '{}'),
    { timeout: 16_000 }).toEqual(strokes);
}

test('a linked frame paints only its published visible branch and keeps the target neutral', async ({ browserName, page: owner, browser, baseURL }) => {
  test.setTimeout(95_000);
  const context = await browser.newContext({ baseURL, viewport: { width: 1260, height: 820 }, reducedMotion: 'reduce' });
  let writer;
  try {
    const fixture = frameFixture();
    const { frame, nested, first, second, free, outside, connector, pen, crossing } = fixture;
    const updates = ['Jeton Jade', 'Jeton Ambre'];
    const originalLabels = [frame.text, nested.text, first.text, second.text];
    const updatedLabels = [frame.text, nested.text, ...updates];
    const colors = Object.values(drawingColors);
    const privateValues = [...new Set([...originalLabels, ...updatedLabels, free.text, outside.text, ...colors,
      ...Object.values(fixture).map(object => object.id)])];
    await context.addInitScript(observeFramePaint, { labels: [...originalLabels, ...updatedLabels, free.text, outside.text, placeholder], colors });
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Noa Zones'), registerByApi(reader, 'Camille Lecture Zones')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const { board: source } = await json(await owner.request.post('/api/boards/import', { data: {
      name: 'Zones originaux de recette', objects: Object.values(fixture),
    } }), 201);
    const targetName = 'Zone liée de recette';
    const target = await createBoardByApi(owner, targetName);
    const sourcePath = `/api/boards/${source.id}`;
    const targetPath = `/api/boards/${target}`;
    const copiesPath = `${targetPath}/synced-copies`;
    await grantByApi(owner, source.id, email, 'viewer');
    await grantByApi(owner, target, email, 'viewer');
    await json(await owner.request.put(`${targetPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
    const { draftScope: targetScope } = await json(await owner.request.get(targetPath));
    const { copyId, revision } = await json(await owner.request.post(copiesPath, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' }, data: {
      id: randomUUID(), sourceBoardId: source.id, sourceObjectId: frame.id, draftScope: targetScope, x: -265, y: -150,
    } }), 201);
    const targetBefore = await json(await reader.request.get(targetPath));
    expect(targetBefore.board.role).toBe('viewer');
    expect(targetBefore.revision).toBe(revision);
    expect(targetBefore.objects).toMatchObject([{ id: copyId, type: 'rect', text: placeholder, x: -265, y: -150, w: frame.w, h: frame.h }]);
    for (const value of [...privateValues, source.id, 'framePreview']) expect(JSON.stringify(targetBefore.objects)).not.toContain(value);

    const projectedIds = [nested, first, second, connector, pen].map(object => object.id);
    const lexicalIds = [...projectedIds].sort();
    const expectedRanks = projectedIds.map(id => lexicalIds.indexOf(id));
    const expectedProjection = (texts) => ({
      copies: [{ id: copyId, material: 0 }],
      materials: [{ source: { boardId: source.id, objectId: frame.id }, content: {
        type: 'frame', text: frame.text, framePreview: { width: frame.w, height: frame.h, idRanks: expectedRanks, objects: [
          previewNode(nested, frame), previewNode(first, frame, texts[0]), previewNode(second, frame, texts[1]),
          { ...previewNode(connector, frame), stroke: drawingColors.connector, strokeWidth: 3, points: connector.points,
            lineAnchors: 'outline', lineRoute: 'elbow', linePattern: 'dashed', lineStartArrow: 'none', lineEndArrow: 'arrow', fromIndex: 1, toIndex: 2 },
          { ...previewNode(pen, frame), stroke: drawingColors.pen, strokeWidth: 4, points: pen.points },
        ] },
      } }],
    });
    const strokes = {
      // Presque alignés, le rectangle et l’ellipse se relient d’un trait droit, à mi-hauteur ; il s’arrête sur le contour de l’ellipse.
      [drawingColors.connector]: { path: [[234, 164], [260.1119691787873, 164]], width: 3, dash: [12, 9] },
      [drawingColors.pen]: { path: [[120, 220], [147, 241], [180, 255]], width: 4, dash: [] },
    };
    await reader.bringToFront();
    await expect.poll(() => reader.evaluate(() => document.visibilityState)).toBe('visible');
    const opened = waitForProjection(reader, copiesPath);
    await reader.goto(`/?board=${target}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    const initial = await opened;
    await expectFrameHeaders(initial);
    const initialProjection = await initial.json();
    expect(initialProjection).toEqual(expectedProjection([first.text, second.text]));
    for (const id of projectedIds) expect(JSON.stringify(initialProjection.materials[0].content)).not.toContain(id);
    const canvas = reader.getByTestId('board-canvas');
    await expectLabels(canvas, originalLabels);
    await expectStrokes(canvas, strokes);

    const cookie = (await owner.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
    expect(Boolean(cookie)).toBe(true);
    writer = connectBoard(baseURL, source.id, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const { draftScope } = await writer.next(event => event.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    const afterEdition = waitForProjection(reader, copiesPath, async response => {
      const { materials } = await response.json();
      return materials?.[0]?.content?.framePreview?.objects?.some(object => object.text === updates[1]) ?? false;
    });
    for (const [index, object] of [first, second].entries()) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, expectedText: object.text, patch: { text: updates[index] } };
      writer.send({ type: 'op', draftScope, op });
      const accepted = await writer.next(event => event.op?.id === op.id || event.opId === op.id);
      expect(accepted.type).toBe('op');
      expect(accepted.op.patch).toEqual({ text: updates[index] });
    }
    const edited = await afterEdition;
    await expectFrameHeaders(edited);
    const updatedProjection = expectedProjection(updates);
    expect(await edited.json()).toEqual(updatedProjection);
    await expectLabels(canvas, updatedLabels);
    const positionsBeforeMove = await canvas.getAttribute('data-linked-frame-labels');
    const editedTag = await edited.headerValue('etag');
    expect(editedTag).toMatch(/^"linked-[0-9a-f]{64}"$/u);

    const moving = [frame, nested, first, second, outside, connector, pen, crossing];
    const delta = { x: 4300, y: -3400 };
    const operations = moving.map(object => ({
      id: randomUUID(), kind: 'update', objectId: object.id, patch: { x: object.x + delta.x, y: object.y + delta.y },
      expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null },
    }));
    const batchId = randomUUID();
    const afterMove = waitForProjection(reader, copiesPath, async response => (await response.headerValue('etag')) !== editedTag);
    writer.send({ type: 'op-batch', id: batchId, draftScope, operations });
    const committed = await Promise.all(operations.map(operation => writer.next(event => event.op?.id === operation.id
      || (event.type === 'batch-error' && event.id === batchId))));
    committed.forEach((event, index) => {
      expect(event.type).toBe('op');
      expect(event.op.patch).toEqual(operations[index].patch);
    });
    const translated = await afterMove;
    await expectFrameHeaders(translated);
    expect(await translated.json()).toEqual(updatedProjection);
    const movedSource = await json(await owner.request.get(sourcePath));
    expect(movedSource.objects.find(object => object.id === frame.id)).toMatchObject(operations[0].patch);
    expect(movedSource.objects.find(object => object.id === free.id)).toEqual(free);
    const paints = Number(await canvas.getAttribute('data-linked-frame-paints'));
    await canvas.press('Escape');
    await expect.poll(async () => Number(await canvas.getAttribute('data-linked-frame-paints'))).toBeGreaterThan(paints);
    await expectLabels(canvas, updatedLabels);
    expect(JSON.parse(await canvas.getAttribute('data-linked-frame-labels'))).toEqual(JSON.parse(positionsBeforeMove));
    await expectStrokes(canvas, strokes);

    await button(reader, 'Options du tableau').click();
    await openExport(reader, 'Exporter en SVG');
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, 'Exporter en SVG').click()]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${targetName}.svg`, browserName));
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain(placeholder);
    for (const value of [...privateValues, source.id, 'framePreview']) expect(svg).not.toContain(value);

    const masked = waitForProjection(reader, copiesPath, async response => (await response.json()).materials?.length === 0);
    await json(await owner.request.delete(`${sourcePath}/share?email=${encodeURIComponent(email)}`));
    const revoked = await masked;
    await expectFrameHeaders(revoked);
    expect(await revoked.json()).toEqual({ copies: [{ id: copyId }], materials: [] });
    await expectLabels(canvas, [placeholder]);
    await expectStrokes(canvas, {});
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const targetAfter = await json(await reader.request.get(targetPath));
    expect(targetAfter.board.role).toBe('viewer');
    expect(targetAfter.revision).toBe(revision);
    expect(targetAfter.objects).toEqual(targetBefore.objects);
  } finally {
    await Promise.all([writer?.close(), context.close()]);
  }
});

test('a linked frame paints and clears its descendant sticky sketch', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1260, height: 820 }, reducedMotion: 'reduce' });
  let writer;
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Source des croquis'), registerByApi(reader, 'Lecture des croquis')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const { frame, nested } = frameFixture();
    const note = { id: randomUUID(), type: 'sticky', text: 'Croquis', frameParentId: nested.id,
      x: 1400, y: 1010, w: 100, h: 80, stickySketch: [[[200, 200], [800, 800]]] };
    const { board: source } = await json(await owner.request.post('/api/boards/import', {
      data: { name: 'Source des croquis', objects: [frame, nested, note] },
    }), 201);
    const target = await createBoardByApi(owner, 'Aperçu du croquis');
    const targetPath = `/api/boards/${target}`;
    const copiesPath = `${targetPath}/synced-copies`;
    const { draftScope } = await json(await owner.request.get(targetPath));
    await json(await owner.request.put(`${targetPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
    await Promise.all([grantByApi(owner, source.id, email, 'viewer'), grantByApi(owner, target, email, 'viewer')]);
    await json(await owner.request.post(copiesPath, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' },
      data: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: frame.id, draftScope, x: -265, y: -150 } }), 201);

    const labels = [frame.text, nested.text, note.text];
    await reader.addInitScript(observeFramePaint, { labels, colors: [sketchInk] });
    await reader.bringToFront();
    const rendered = waitForProjection(reader, copiesPath);
    await reader.goto(`/?board=${target}`);
    await expectFrameHeaders(await rendered);
    const canvas = reader.getByTestId('board-canvas');
    await expectLabels(canvas, labels);
    await expectStrokes(canvas, { [sketchInk]: { path: [[120, 126], [180, 174]], width: 1.44, dash: [] } });

    const cookie = (await owner.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
    expect(cookie).toBeTruthy();
    writer = connectBoard(baseURL, source.id, `${cookie.name}=${cookie.value}`);
    await writer.open;
    const state = await writer.next(event => event.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { stickySketch: null },
      expectedFrameLayout: { x: note.x, y: note.y, parentId: nested.id,
        stickySketch: { observedRevision: state.revision, strokes: note.stickySketch } } };
    const cleared = waitForProjection(reader, copiesPath, async response => {
      const { materials } = await response.json();
      const preview = materials?.[0]?.content?.framePreview;
      return !!preview && !preview.stickySketches;
    });
    writer.send({ type: 'op', draftScope: state.draftScope, op });
    expect((await writer.next(event => event.op?.id === op.id || event.opId === op.id)).type).toBe('op');
    await expectFrameHeaders(await cleared);
    await expectLabels(canvas, labels);
    await expectStrokes(canvas, {});
  } finally { await Promise.all([writer?.close(), context.close()]); }
});

test('a linked frame falls back one negotiated version at a time and paints the legacy response', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1260, height: 820 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Source des aperçus'), registerByApi(reader, 'Lecture des aperçus')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const { frame, nested, first } = frameFixture();
    const { board: source } = await json(await owner.request.post('/api/boards/import', {
      data: { name: 'Source des formats', objects: [frame, nested, first] },
    }), 201);
    const target = await createBoardByApi(owner, 'Aperçu compatible');
    const targetPath = `/api/boards/${target}`;
    const copiesPath = `${targetPath}/synced-copies`;
    const { draftScope } = await json(await owner.request.get(targetPath));
    await json(await owner.request.put(`${targetPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
    await Promise.all([grantByApi(owner, source.id, email, 'viewer'), grantByApi(owner, target, email, 'viewer')]);
    await json(await owner.request.post(copiesPath, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' },
      data: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: frame.id, draftScope, x: -265, y: -150 } }), 201);
    const labels = [frame.text, nested.text, first.text];
    await reader.addInitScript(observeFramePaint, { labels, colors: [] });
    const versions = [];
    await context.route(`**${copiesPath}`, async route => {
      const version = route.request().headers()['x-canevif-frame-projection'];
      versions.push(version);
      if (version === '1') await route.continue();
      else await route.fulfill({ status: 400, json: { code: 'invalid_request', message: 'Format d’aperçu de zone invalide.' } });
    });
    const rendered = waitForProjection(reader, copiesPath);
    await reader.bringToFront();
    await reader.goto(`/?board=${target}`);
    const response = await rendered;
    expect(await response.request().headerValue('x-canevif-frame-projection')).toBe('1');
    expect(versions.slice(0, 11)).toEqual(['11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1']);
    await expectLabels(reader.getByTestId('board-canvas'), labels);
  } finally { await context.close(); }
});
