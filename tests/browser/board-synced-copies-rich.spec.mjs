import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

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
  expect(await response.request().headerValue('x-monapp-projection')).toBe('compact');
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

test('rich linked copies render native previews and keep their persistent scene and exports neutral', async ({ page: owner, browser, baseURL }) => {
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
      const receipt = await json(await owner.request.post(copiesPath, { headers: { 'X-MonApp-Account': user.id }, data: {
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
      'monapp-document/1', 'monapp-chart/1', 'monapp-table/1'];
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
    await expect(button(reader, 'Ouvrir l’original')).toBeVisible();
    await canvas.press('Enter');
    await expect(reader.getByRole('dialog', { name: 'Document', exact: true })).toHaveCount(0);
    await expect(reader.getByTestId('canvas-text-editor')).toHaveCount(0);

    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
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
    await showBoardOptionsGroup(reader, 'Exporter');
    const [download] = await Promise.all([
      reader.waitForEvent('download'),
      button(reader, 'Exporter en SVG').click(),
    ]);
    expect(download.suggestedFilename()).toBe(`${targetName}.svg`);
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
    expect(await revoked.request().headerValue('x-monapp-projection')).toBe('compact');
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
