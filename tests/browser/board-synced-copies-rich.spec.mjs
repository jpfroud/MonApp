import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, openExport, showObjectProperties, expectedDownloadFilename } from './support.mjs';

const neutral = 'Copie liée';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const documentText = (title, text) => encodeBoardDocument({ title, blocks: [{ id: 'texte', kind: 'paragraph', text }] });
const chartText = (title, label, value) => encodeBoardChart({
  kind: 'bar', title, series: 'Mesure', unit: '', rows: [{ label, value }],
});

function examples() {
  const document = { before: ['Document Azur', 'Paragraphe Azur'], after: ['Document Opale', 'Paragraphe Opale'] };
  const chart = { before: ['Budget Nacre', 'Lot Nacre'], after: ['Budget Ambre', 'Lot Ambre'] };
  const code = { before: ['const repereIndigo = 741;'], after: ['const repereJade = 853;'] };
  const grid = { before: ['Cellule Quartz'], after: ['Cellule Sienne', 'Case Agate'] };
  const cases = [
    { type: 'document', x: -462, y: -280, w: 398, h: 200, markers: document,
      initial: documentText(...document.before), updated: documentText(...document.after) },
    { type: 'chart', x: 45, y: -280, w: 419, h: 212, markers: chart,
      initial: chartText(...chart.before, 18), updated: chartText(...chart.after, 37) },
    { type: 'code', x: -462, y: 16, w: 398, h: 162, markers: code,
      initial: code.before[0], updated: code.after[0] },
    { type: 'table', x: 45, y: 16, w: 419, h: 164, markers: grid,
      initial: grid.before[0], updated: serializeTableText([grid.after, ['Valeur A', 'Valeur B']]) },
  ];
  return cases.map(item => ({
    ...item,
    object: { id: randomUUID(), type: item.type, x: item.x, y: item.y, w: item.w, h: item.h, text: item.initial },
  }));
}

function observeRichLabels({ markers, neutralLabel }) {
  const markerSet = new Set(markers);
  const context = CanvasRenderingContext2D.prototype;
  const clear = context.clearRect;
  const fill = context.fillText;
  const painted = new WeakMap();
  context.clearRect = function (...args) {
    const result = Reflect.apply(clear, this, args);
    if (this.canvas.dataset.testid === 'board-canvas') {
      painted.set(this.canvas, { labels: new Set(), neutral: 0 });
      this.canvas.dataset.richCopyLabels = '[]';
      this.canvas.dataset.richCopyPlaceholders = '0';
    }
    return result;
  };
  context.fillText = function (...args) {
    const result = Reflect.apply(fill, this, args);
    const paint = painted.get(this.canvas);
    if (paint && args[0] === neutralLabel) this.canvas.dataset.richCopyPlaceholders = String(++paint.neutral);
    else if (paint && markerSet.has(args[0])) {
      paint.labels.add(args[0]);
      this.canvas.dataset.richCopyLabels = JSON.stringify([...paint.labels].sort());
    }
    return result;
  };
}

function observeLinkedTextInk({ labels, neutralLabel }) {
  const context = CanvasRenderingContext2D.prototype;
  const clear = context.clearRect;
  const fill = context.fillText;
  const frames = new WeakMap();
  context.clearRect = function (...args) {
    const result = Reflect.apply(clear, this, args);
    if (this.canvas.dataset.testid === 'board-canvas') {
      frames.set(this.canvas, { labels: {}, placeholders: 0 });
      this.canvas.dataset.linkedTextPaint = '{}';
      this.canvas.dataset.linkedTextPlaceholders = '0';
    }
    return result;
  };
  context.fillText = function (...args) {
    const result = Reflect.apply(fill, this, args);
    const frame = frames.get(this.canvas);
    if (frame && labels.includes(args[0])) {
      frame.labels[args[0]] = this.fillStyle;
      this.canvas.dataset.linkedTextPaint = JSON.stringify(frame.labels);
    } else if (frame && args[0] === neutralLabel) {
      this.canvas.dataset.linkedTextPlaceholders = String(++frame.placeholders);
    }
    return result;
  };
}

function observeLinkedCellPoints(labels) {
  const context = CanvasRenderingContext2D.prototype;
  const fill = context.fillText;
  const clear = context.clearRect;
  window.linkedCellPoints = {};
  context.clearRect = function (...args) {
    if (this.canvas.dataset.testid === 'board-canvas') window.linkedCellPoints = {};
    return Reflect.apply(clear, this, args);
  };
  context.fillText = function (text, x, baseline, ...rest) {
    if (this.canvas.dataset.testid === 'board-canvas' && labels.includes(text)) {
      const metrics = this.measureText(text);
      const point = this.getTransform().transformPoint(new DOMPoint(x + metrics.width / 2,
        baseline + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2));
      const box = this.canvas.getBoundingClientRect();
      window.linkedCellPoints[text] = { x: box.left + point.x * box.width / this.canvas.width,
        y: box.top + point.y * box.height / this.canvas.height };
    }
    return Reflect.apply(fill, this, [text, x, baseline, ...rest]);
  };
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function expectPaint(canvas, labels, placeholders) {
  await expect(canvas).toHaveAttribute('data-rich-copy-labels', JSON.stringify([...labels].sort()), { timeout: 16_000 });
  await expect(canvas).toHaveAttribute('data-rich-copy-placeholders', String(placeholders));
}

function waitForProjection(reader, path, matches = () => true) {
  return reader.waitForResponse(response => response.status() === 200 && response.request().method() === 'GET'
    && new URL(response.url()).pathname === path && matches(response), { timeout: 16_000 });
}

async function expectRichProjection(response, source, placements, copyIds, version) {
  expect(await response.request().headerValue('x-canevif-projection')).toBe('compact');
  const values = await response.json();
  expect(Object.keys(values).sort()).toEqual(['copies', 'materials']);
  const { copies, materials } = values;
  expect(copies.map(copy => copy.id)).toEqual(copyIds);
  expect(materials).toHaveLength(copyIds.length);
  expect(new Set(copies.map(copy => copy.material)).size).toBe(copyIds.length);
  for (const [index, copy] of copies.entries()) {
    expect(copy).toEqual({ id: copyIds[index], material: expect.any(Number) });
    expect(materials[copy.material]).toEqual({
      source: { boardId: source.id, objectId: placements[index].object.id },
      content: { type: placements[index].type, text: placements[index][version] },
    });
  }
}

test('rich linked copies render native previews and keep their persistent scene and exports neutral', async ({ browserName, page: owner, browser, baseURL }) => {
  test.setTimeout(95_000);
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1390, height: 900 }, reducedMotion: 'reduce' });
  let writer;
  try {
    const placements = examples();
    const before = placements.flatMap(item => item.markers.before);
    const after = placements.flatMap(item => item.markers.after);
    await readerContext.addInitScript(observeRichLabels, { markers: [...before, ...after], neutralLabel: neutral });
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Nora Formats Riches'), registerByApi(reader, 'Camille Copie Liée')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const { board: source } = await json(await owner.request.post('/api/boards/import', { data: {
      name: 'Originaux riches de recette', objects: placements.map(item => item.object),
    } }), 201);
    const targetName = 'Copies riches de recette';
    const target = await createBoardByApi(owner, targetName);
    const sourcePath = `/api/boards/${source.id}`;
    const targetPath = `/api/boards/${target}`;
    const copiesPath = `${targetPath}/synced-copies`;
    await grantByApi(owner, source.id, email, 'viewer');
    await grantByApi(owner, target, email, 'editor');
    await json(await owner.request.put(`${targetPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
    const { draftScope: scope } = await json(await owner.request.get(targetPath));
    const copyIds = [];
    for (const { object } of placements) {
      const id = randomUUID();
      const receipt = await json(await owner.request.post(copiesPath, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' }, data: {
        id, sourceBoardId: source.id, sourceObjectId: object.id, draftScope: scope, x: object.x, y: object.y,
      } }), 201);
      expect(receipt.copyId).toBe(id);
      copyIds.push(id);
    }

    const persisted = await json(await reader.request.get(targetPath));
    expect(persisted.objects.map(({ id, type, text }) => ({ id, type, text }))).toEqual(
      copyIds.map(id => ({ id, type: 'rect', text: neutral })),
    );
    const privateValues = [...before, ...after, ...placements.map(item => item.object.id), source.id,
      'canevif/document', 'canevif/chart', 'canevif/table'];
    for (const value of privateValues) expect(JSON.stringify(persisted.objects)).not.toContain(value);

    await reader.bringToFront();
    const initialProjection = waitForProjection(reader, copiesPath);
    await reader.goto(`/?board=${target}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('.zoom-percent')).toHaveText('100%');
    await expectRichProjection(await initialProjection, source, placements, copyIds, 'initial');
    const canvas = reader.getByTestId('board-canvas');
    await expectPaint(canvas, before, 0);
    const area = await canvas.boundingBox();
    expect(area).toBeTruthy();
    await canvas.click({ position: { x: Math.round(area.width / 2 + placements[0].x + 80),
      y: Math.round(area.height / 2 + placements[0].y + 70) } });
    await showObjectProperties(reader);
    await expect(button(reader, 'Ouvrir l’original')).toBeVisible();
    await canvas.press('Enter');
    await expect(reader.getByRole('dialog', { name: 'Document', exact: true })).toHaveCount(0);
    await expect(reader.getByTestId('canvas-text-editor')).toHaveCount(0);

    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, source.id, `${session.name}=${session.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    const updatedProjection = waitForProjection(reader, copiesPath, async response => {
      const { copies, materials } = await response.json();
      return copies.length === copyIds.length && copies.every((copy, index) => materials?.[copy.material]?.content?.text === placements[index].updated);
    });
    for (const { object, initial, updated } of placements) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, expectedText: initial, patch: { text: updated } };
      writer.send({ type: 'op', draftScope, op });
      const result = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(result.type).toBe('op');
      expect(result.op.patch).toEqual({ text: updated });
    }
    await expectRichProjection(await updatedProjection, source, placements, copyIds, 'updated');
    await expectPaint(canvas, after, 0);

    await button(reader, 'Options du tableau').click();
    await openExport(reader, 'Exporter en SVG');
    const [download] = await Promise.all([
      reader.waitForEvent('download'),
      button(reader, 'Exporter en SVG').click(),
    ]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${targetName}.svg`, browserName));
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toContain('<svg');
    expect(svg.match(/Copie liée/gu)).toHaveLength(copyIds.length);
    for (const value of privateValues) expect(svg).not.toContain(value);

    const neutralResponse = waitForProjection(reader, copiesPath, async response => {
      const { copies, materials } = await response.json();
      return materials?.length === 0 && copies.length === copyIds.length && copies.every(copy => copy.material === undefined);
    });
    await json(await owner.request.delete(`${sourcePath}/share?email=${encodeURIComponent(email)}`));
    const revoked = await neutralResponse;
    expect(await revoked.request().headerValue('x-canevif-projection')).toBe('compact');
    expect(await revoked.json()).toEqual({ copies: copyIds.map(id => ({ id })), materials: [] });
    await expectPaint(canvas, [], copyIds.length);
    await expect(button(reader, 'Ouvrir l’original')).toHaveCount(0);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const final = await json(await reader.request.get(targetPath));
    expect(final.revision).toBe(persisted.revision);
    expect(final.objects).toEqual(persisted.objects);
  } finally {
    await Promise.all([writer?.close(), readerContext.close()]);
  }
});

test('format-only changes paint linked labels, frame grid lists and direct grid lists until authorization is revoked', async ({ page: owner, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1390, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  let writer;
  try {
    const shape = { id: randomUUID(), type: 'ellipse', text: 'Repère', x: -340, y: -120, w: 230, h: 150, textColor: '#283057', fontSize: 20 };
    const frame = { id: randomUUID(), type: 'frame', text: 'Zone', x: 20, y: -120, w: 340, h: 360 };
    const inner = { id: randomUUID(), type: 'sticky', text: 'Décision', x: 68, y: -62, w: 200, h: 128,
      frameParentId: frame.id, textColor: '#283057', fontSize: 22 };
    const lines = ['Préparer', 'Relire'];
    const cell = lines.join('\n');
    const grid = { id: randomUUID(), type: 'table', text: serializeTableText([['Ordre'], [cell]]),
      x: 68, y: 76, w: 220, h: 128, frameParentId: frame.id, textColor: '#283057', fontSize: 16 };
    const directLines = ['Écrire', 'Vérifier'];
    const direct = { id: randomUUID(), type: 'table', text: serializeTableText([['Actions'], [directLines.join('\n')]]),
      x: -340, y: 85, w: 220, h: 128, textColor: '#283057', fontSize: 16 };
    const labels = [shape.text, inner.text, ...lines, ...directLines];
    await readerContext.addInitScript(observeLinkedTextInk, { labels: [...labels, '1.', '2.'], neutralLabel: neutral });
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Original'), registerByApi(reader, 'Camille Destination')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const { board: source } = await json(await owner.request.post('/api/boards/import', { data: {
      name: 'Tableau source', objects: [shape, frame, inner, grid, direct],
    } }), 201);
    const target = await createBoardByApi(owner, 'Tableau de destination');
    const sourcePath = `/api/boards/${source.id}`;
    const targetPath = `/api/boards/${target}`;
    const copiesPath = `${targetPath}/synced-copies`;
    await grantByApi(owner, source.id, email, 'viewer');
    await grantByApi(owner, target, email, 'editor');
    await json(await owner.request.put(`${targetPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
    const { draftScope, revision: initialRevision } = await json(await owner.request.get(targetPath));
    const copyIds = [];
    for (const original of [shape, frame, direct]) {
      const { copyId } = await json(await owner.request.post(copiesPath, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' }, data: {
        id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: original.x, y: original.y,
      } }), 201);
      copyIds.push(copyId);
    }
    await reader.bringToFront();
    const initialProjection = waitForProjection(reader, copiesPath);
    await reader.goto(`/?board=${target}`);
    const initial = await initialProjection;
    const canvas = reader.getByTestId('board-canvas');
    const ink = () => canvas.getAttribute('data-linked-text-paint').then(value => JSON.parse(value ?? '{}'));
    const paint = (entries, color) => Object.fromEntries(entries.map(label => [label, color]));
    const plainInk = paint(labels, '#283057');
    await expect.poll(ink).toEqual(plainInk);
    expect(await initial.request().headerValue('x-canevif-synced-text-formats')).toBe('1');
    expect(await initial.request().headerValue('x-canevif-frame-projection')).toBe('11');
    expect(initial.headers()['x-canevif-synced-text-formats']).toBe('1');

    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, source.id, `${session.name}=${session.value}`,
      [['account', user.id], ['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1'], ['richTextShapeLabels', '1'],
        ['richTextCells', '1'], ['richTextCellLists', '1'], ['richTextCellLinks', '1']]);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    const destination = 'https://example.test/destination-non-projetee';
    const negotiatedColor = '#d10068';
    let revision = snapshot.revision;
    for (const object of [shape, inner]) {
      const op = { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: revision, expectedText: object.text,
        expectedTextFormat: null, patch: {}, textFormat: { version: 1, label: { basis: object.text,
          runs: [{ start: 0, end: object.text.length, color: negotiatedColor, link: destination }] } } };
      writer.send({ type: 'op-rich-text', draftScope: snapshot.draftScope, op });
      const applied = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(applied.type).toBe('op');
      expect(applied.op.patch).toEqual({});
      revision = applied.revision;
    }
    for (const [table, bodyLines] of [[grid, lines], [direct, directLines]]) {
      const basis = bodyLines.join('\n');
      const fields = [{ id: randomUUID(), kind: 'text' }];
      const rowLayout = { ids: [randomUUID()], edges: [] };
      const gridFields = async () => json(await owner.request.get(`${sourcePath}/table-fields/${table.id}`, {
        headers: { 'X-Canevif-Table-Relations': '1' },
      }));
      const initialize = { id: randomUUID(), kind: 'update', objectId: table.id, expectedText: table.text,
        expectedTableFields: await gridFields(), patch: { text: table.text, tableFields: fields, tableRowLayout: rowLayout } };
      writer.send({ type: 'op', draftScope: snapshot.draftScope, op: initialize });
      const initialized = await writer.next(message => message.op?.id === initialize.id || message.opId === initialize.id);
      expect(initialized.type).toBe('op');
      const styleCell = { id: randomUUID(), objectId: table.id, observedRevision: initialized.revision,
        expectedTableFields: await gridFields(), rowId: rowLayout.ids[0], columnId: fields[0].id,
        expectedText: basis, expectedTextFormat: null, text: basis, textFormat: { version: 1, label: { basis,
          runs: [{ start: 0, end: basis.length, color: negotiatedColor, link: destination }],
          list: [{ start: 0, kind: 'ordered', depth: 1 }, { start: bodyLines[0].length + 1, kind: 'ordered', depth: 1 }],
        } } };
      writer.send({ type: 'op-rich-cell', draftScope: snapshot.draftScope, op: styleCell });
      const styled = await writer.next(message => message.op?.id === styleCell.id || message.opId === styleCell.id);
      expect(styled.type).toBe('op');
    }
    const richInk = { ...paint(labels, negotiatedColor), '1.': '#283057', '2.': '#283057' };
    await expect.poll(ink, { timeout: 16_000 }).toEqual(richInk);
    const area = await canvas.boundingBox();
    await canvas.click({ position: { x: Math.round(area.width / 2 + shape.x + shape.w / 2),
      y: Math.round(area.height / 2 + shape.y + shape.h / 2) } });
    await showObjectProperties(reader);
    await expect(button(reader, 'Ouvrir l’original')).toBeVisible();
    await canvas.press('Enter');
    await expect(reader.getByTestId('canvas-text-editor')).toHaveCount(0);
    await expect(reader.locator(`a[href="${destination}"]`)).toHaveCount(0);

    // Let the real endpoint serve its historical representation while the same reader stays open.
    await reader.route(url => url.pathname === copiesPath, async route => {
      const headers = await route.request().allHeaders();
      delete headers['x-canevif-synced-text-formats'];
      const response = await route.fetch({ headers });
      await route.fulfill({ response });
    });
    await expect.poll(ink, { timeout: 16_000 }).toEqual(plainInk);
    await reader.unrouteAll({ behavior: 'wait' });
    await expect.poll(ink, { timeout: 16_000 }).toEqual(richInk);

    const neutralResponse = waitForProjection(reader, copiesPath, async response => (await response.json()).materials?.length === 0);
    await json(await owner.request.delete(`${sourcePath}/share?email=${encodeURIComponent(email)}`));
    expect(await (await neutralResponse).json()).toEqual({ copies: copyIds.map(id => ({ id })), materials: [] });
    await expect.poll(ink).toEqual({});
    await expect(canvas).toHaveAttribute('data-linked-text-placeholders', '3');
    await expect(button(reader, 'Ouvrir l’original')).toHaveCount(0);
    const persisted = await json(await reader.request.get(targetPath));
    expect(persisted.revision).toBe(initialRevision + copyIds.length);
    expect(persisted.objects.every(object => object.text === neutral)).toBe(true);
  } finally {
    await Promise.all([writer?.close(), readerContext.close()]);
  }
});

test('painted links in a linked grid and inside a linked frame revalidate their source before opening', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1390, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const externalRequests = [];
  const destinationServer = createServer((request, response) => {
    if (['/grille-liee', '/zone-lie'].includes(request.url)) externalRequests.push({ path: request.url, referer: request.headers.referer });
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><title>Destination de recette</title>');
  });
  let writer;
  try {
    destinationServer.listen(0, '127.0.0.1');
    await once(destinationServer, 'listening');
    const labels = ['GuideDirect', 'GuideCadre'];
    const destinations = ['/grille-liee', '/zone-lie'].map(path => `http://127.0.0.1:${destinationServer.address().port}${path}`);
    await context.addInitScript(observeLinkedCellPoints, labels);
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Autrice des liens'), registerByApi(reader, 'Lectrice des liens')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const frame = { id: randomUUID(), type: 'frame', text: 'Zone source', x: 30, y: -160, w: 340, h: 320 };
    const direct = { id: randomUUID(), type: 'table', text: serializeTableText([['Ressource'], [labels[0]]]), x: -380, y: -160, w: 280, h: 140, fontSize: 22 };
    const nested = { ...direct, id: randomUUID(), text: serializeTableText([['Ressource'], [labels[1]]]), x: 60, y: -100, frameParentId: frame.id };
    const { board: source } = await json(await owner.request.post('/api/boards/import', { data: { name: 'Source des liens', objects: [frame, direct, nested] } }), 201);
    const target = await createBoardByApi(owner, 'Liens copiés');
    const targetPath = `/api/boards/${target}`, copiesPath = targetPath + '/synced-copies';
    await Promise.all([grantByApi(owner, source.id, email, 'viewer'), grantByApi(owner, target, email, 'viewer')]);
    await json(await owner.request.put(targetPath + '/start-view', { data: { x: 0, y: 0, zoom: 1 } }));
    const { draftScope } = await json(await owner.request.get(targetPath));
    const copyIds = [];
    for (const object of [direct, frame]) {
      const { copyId } = await json(await owner.request.post(copiesPath, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' }, data: {
        id: randomUUID(), draftScope, sourceBoardId: source.id, sourceObjectId: object.id, x: object.x, y: object.y,
      } }), 201);
      copyIds.push(copyId);
    }
    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    writer = connectBoard(baseURL, source.id, `${session.name}=${session.value}`, [['account', user.id], ['richText', '1'], ['richTextCells', '1'], ['richTextCellLinks', '1']]);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    for (const [index, table] of [direct, nested].entries()) {
      const fields = [{ id: randomUUID(), kind: 'text' }];
      const rowLayout = { ids: [randomUUID()], edges: [] };
      const state = async () => json(await owner.request.get(`/api/boards/${source.id}/table-fields/${table.id}`, { headers: { 'X-Canevif-Table-Relations': '1' } }));
      const initialize = { id: randomUUID(), kind: 'update', objectId: table.id, expectedText: table.text,
        expectedTableFields: await state(), patch: { text: table.text, tableFields: fields, tableRowLayout: rowLayout } };
      writer.send({ type: 'op', draftScope: snapshot.draftScope, op: initialize });
      const initialized = await writer.next(message => message.op?.id === initialize.id || message.opId === initialize.id);
      expect(initialized.type).toBe('op');
      const basis = labels[index];
      const edit = { id: randomUUID(), objectId: table.id, observedRevision: initialized.revision, rowId: rowLayout.ids[0], columnId: fields[0].id,
        expectedTableFields: await state(), expectedText: basis, expectedTextFormat: null, text: basis,
        textFormat: { version: 1, label: { basis, runs: [{ start: 0, end: basis.length, link: destinations[index] }] } } };
      writer.send({ type: 'op-rich-cell', draftScope: snapshot.draftScope, op: edit });
      expect((await writer.next(message => message.op?.id === edit.id || message.opId === edit.id)).type).toBe('op');
    }
    await reader.bringToFront();
    const projection = waitForProjection(reader, copiesPath);
    await reader.goto(`/?board=${target}`);
    const delivered = await projection;
    expect(await delivered.request().headerValue('x-canevif-frame-projection')).toBe('11');
    const data = await delivered.json();
    expect(JSON.stringify(data)).toContain(destinations[0]);
    expect(JSON.stringify(data)).toContain(destinations[1]);
    for (const [index, label] of labels.entries()) {
      await expect.poll(() => reader.evaluate(label => window.linkedCellPoints?.[label], label)).toBeTruthy();
      const point = await reader.evaluate(label => window.linkedCellPoints[label], label);
      await reader.mouse.click(point.x, point.y);
      const trigger = button(reader, 'Liens des cellules');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      const link = reader.getByRole('link', { name: label, exact: true });
      const href = await link.getAttribute('href');
      expect(href).toContain(`${copiesPath}/${copyIds[index]}?view=cell-link`);
      expect(href).not.toContain(destinations[index]);
      if (index === 1) {
        await trigger.press('Escape');
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        await trigger.press('Enter');
        await expect(link).toBeFocused();
      }
      const [opened] = await Promise.all([reader.waitForEvent('popup', { timeout: 10_000 }),
        index === 0 ? link.click() : reader.keyboard.press('Enter')]);
      await opened.waitForURL(destinations[index], { timeout: 10_000 });
      expect(await opened.evaluate(() => window.opener === null)).toBe(true);
      await opened.close();
      expect(externalRequests.at(-1)).toEqual({ path: new URL(destinations[index]).pathname, referer: undefined });
      await reader.bringToFront();
      await expect.poll(async () => (await reader.request.get(targetPath)).status()).toBe(200);
    }
    expect(externalRequests).toHaveLength(2);
    // Keep an old internal link as a witness while the source grant is revoked.
    await expect.poll(() => reader.evaluate(label => window.linkedCellPoints?.[label], labels[0])).toBeTruthy();
    const point = await reader.evaluate(label => window.linkedCellPoints[label], labels[0]);
    await reader.mouse.click(point.x, point.y);
    const stale = await reader.getByRole('link', { name: labels[0], exact: true }).getAttribute('href');
    await json(await owner.request.delete(`/api/boards/${source.id}/share?email=${encodeURIComponent(email)}`));
    const denied = await reader.request.get(stale, { maxRedirects: 0 });
    expect(denied.status()).toBe(409);
    expect(denied.headers().location).toBeUndefined();
    await expect(button(reader, 'Liens des cellules')).toHaveCount(0, { timeout: 16_000 });
    expect(externalRequests).toHaveLength(2);
  } finally {
    await Promise.all([writer?.close(), context.close(), new Promise(resolve => destinationServer.close(resolve))]);
  }
});
