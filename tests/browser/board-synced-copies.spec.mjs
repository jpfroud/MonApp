import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, openExport, showBoardOptionsGroup, showObjectProperties, expectedDownloadFilename } from './support.mjs';

const insertionTitle = 'Insérer une copie liée';
const placeholder = 'Copie liée';
// The canvas probe observes one fillText call at a time.
const initial = 'Silex';
const updated = 'Jaspe';
const labels = [placeholder, initial, updated];
const projectionTag = /^"linked-[0-9a-f]{64}"$/u;
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const objectRoute = (boardId, objectId) => `/?board=${boardId}#object=${objectId}`;

function observeCurrentScene(markers) {
  const prototype = CanvasRenderingContext2D.prototype;
  const clear = prototype.clearRect;
  const fill = prototype.fillText;
  prototype.clearRect = function (...args) {
    const result = Reflect.apply(clear, this, args);
    if (this.canvas.dataset.testid === 'board-canvas') this.canvas.dataset.syncedLabels = '0';
    return result;
  };
  prototype.fillText = function (...args) {
    const result = Reflect.apply(fill, this, args);
    if (this.canvas.dataset.testid === 'board-canvas') {
      const index = markers.indexOf(args[0]);
      if (index >= 0) this.canvas.dataset.syncedLabels = String(Number(this.canvas.dataset.syncedLabels ?? 0) | (1 << index));
    }
    return result;
  };
}

function observeCopyFetch(path) {
  const fetch = window.fetch;
  const observed = [];
  window.canevifTestCopyFetches = observed;
  window.fetch = function (input, options) {
    const request = Reflect.apply(fetch, this, [input, options]);
    if (input !== path) return request;
    return request.then(response => {
      if (observed.length < 8) observed.push({
        status: response.status,
        etag: response.headers.get('etag'),
        cacheControl: response.headers.get('cache-control'),
        ifNoneMatch: new Headers(options?.headers).get('if-none-match'),
      });
      return response;
    });
  };
}

async function show(page) {
  await page.bringToFront();
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe('visible');
}

async function openBoard(page, path) {
  await page.goto(path);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function expectCurrentLabel(page, label) {
  const flag = String(1 << labels.indexOf(label));
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toHaveAttribute('data-synced-labels', flag, { timeout: 16_000 });
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

function isCopyRead(request, copiesPath) {
  return request.method() === 'GET' && new URL(request.url()).pathname === copiesPath;
}

function waitForCopyRead(page, copiesPath, matches = () => true) {
  return page.waitForResponse(response => isCopyRead(response.request(), copiesPath) && matches(response), { timeout: 16_000 });
}

async function expectCompactRequest(response) {
  expect(await response.request().headerValue('x-canevif-projection')).toBe('compact');
}

function authorizedProjection(copyId, source, original, text) {
  return {
    copies: [{ id: copyId, material: 0 }],
    materials: [{ source: { boardId: source.id, objectId: original.id }, content: { type: original.type, fill: original.fill, text } }],
  };
}

test('a live linked copy shows the source only while the target member can read it', async ({ page: owner, browser, browserName, baseURL }) => {
  test.setTimeout(110_000);
  const contexts = [];
  let writer;
  async function participant() {
    const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', viewport: { width: 1160, height: 760 } });
    contexts.push(context);
    await context.addInitScript(observeCurrentScene, labels);
    return context.newPage();
  }
  try {
    const editor = await participant();
    const sharedReader = await participant();
    const targetReader = await participant();
    const [, editorEmail, sharedEmail, targetEmail] = await Promise.all([
      registerByApi(owner, 'Noa Propriétaire'),
      registerByApi(editor, 'Léa Édition'),
      registerByApi(sharedReader, 'Camille Deux Tableaux'),
      registerByApi(targetReader, 'Sacha Cible'),
    ]);
    const original = { id: randomUUID(), type: 'sticky', x: -90, y: -55, w: 210, h: 110, text: initial, fill: '#bde9e1' };
    const { board: source } = await json(await owner.request.post('/api/boards/import', { data: {
      name: 'Origine Quartz', objects: [original],
    } }), 201);
    const targetName = 'Destination Quartz';
    const targetId = await createBoardByApi(owner, targetName);
    const sourcePath = `/api/boards/${source.id}`;
    const targetPath = `/api/boards/${targetId}`;
    const copiesPath = `${targetPath}/synced-copies`;
    await grantByApi(owner, source.id, editorEmail, 'editor');
    await grantByApi(owner, source.id, sharedEmail, 'viewer');
    await grantByApi(owner, targetId, editorEmail, 'editor');
    await grantByApi(owner, targetId, sharedEmail, 'viewer');
    await grantByApi(owner, targetId, targetEmail, 'viewer');

    await show(editor);
    await openBoard(editor, objectRoute(source.id, original.id));
    const sourceProperties = await showObjectProperties(editor, 'Étiquettes, liens et actions');
    await button(sourceProperties, 'Lien vers l’objet').click();
    const linkDialog = editor.getByRole('dialog', { name: 'Lien vers l’objet', exact: true });
    const objectLink = await linkDialog.getByRole('textbox', { name: 'Adresse de l’objet', exact: true }).inputValue();
    const normalLink = new URL(objectLink);
    expect(normalLink.origin).toBe(new URL(baseURL).origin);
    expect(normalLink.searchParams.get('board')).toBe(source.id);
    expect(new URLSearchParams(normalLink.hash.slice(1)).get('object')).toBe(original.id);

    await show(targetReader);
    await openBoard(targetReader, `/?board=${targetId}`);
    await show(editor);
    await openBoard(editor, `/?board=${targetId}`);
    await button(editor, 'Options du tableau').click();
    await showBoardOptionsGroup(editor, 'Insérer et importer');
    await button(editor, insertionTitle).click();
    const insertion = editor.getByRole('dialog', { name: insertionTitle, exact: true });
    await insertion.getByRole('textbox', { name: 'Lien vers l’objet', exact: true }).fill(objectLink);
    const [created] = await Promise.all([
      editor.waitForResponse(response => new URL(response.url()).pathname === copiesPath && response.request().method() === 'POST'),
      button(insertion, 'Insérer la copie').click(),
    ]);
    expect(created.status()).toBe(201);
    const { copyId, revision } = await created.json();
    await expect(insertion).toHaveCount(0);
    await expectCurrentLabel(editor, initial);
    await show(targetReader);
    await expectCurrentLabel(targetReader, placeholder);

    await show(sharedReader);
    await sharedReader.addInitScript(observeCopyFetch, copiesPath);
    const readStarts = new WeakMap();
    const copyReads = [];
    sharedReader.on('request', request => {
      if (isCopyRead(request, copiesPath)) readStarts.set(request, performance.now());
    });
    sharedReader.on('response', response => {
      if (isCopyRead(response.request(), copiesPath)) copyReads.push(response);
    });
    const firstCopyRead = waitForCopyRead(sharedReader, copiesPath);
    await openBoard(sharedReader, `/?board=${targetId}`);
    const first = await firstCopyRead;
    await expectCompactRequest(first);
    expect(await json(first)).toEqual(authorizedProjection(copyId, source, original, initial));
    expect(await first.request().headerValue('if-none-match')).toBeNull();
    expect(await first.headerValue('cache-control')).toBe('no-store');
    const tag = await first.headerValue('etag');
    expect(tag).toMatch(projectionTag);
    await expectCurrentLabel(sharedReader, initial);

    const firstStarted = readStarts.get(first.request());
    expect(Number.isFinite(firstStarted)).toBe(true);
    let previousStart = firstStarted;
    for (let pass = 0; pass < 2; pass++) {
      const readIndex = pass + 1;
      await expect.poll(() => copyReads.length, { timeout: 16_000 }).toBeGreaterThan(readIndex);
      const renewal = copyReads[readIndex];
      await expectCompactRequest(renewal);
      expect(await renewal.request().headerValue('if-none-match')).toBe(tag);
      expect(await renewal.headerValue('etag')).toBe(tag);
      expect(await renewal.headerValue('cache-control')).toBe('no-store');
      await expect.poll(() => sharedReader.evaluate(index => window.canevifTestCopyFetches[index] ?? null, readIndex),
        { timeout: 5_000, message: 'Native fetch must receive the conditional 304' })
        .toEqual({ status: 304, etag: tag, cacheControl: 'no-store', ifNoneMatch: tag });
      if (browserName === 'webkit' && renewal.status() === 200) {
        // WebKit's inspector can report a merged status even though fetch receives a bare 304.
        expect((await renewal.request().sizes()).responseBodySize).toBe(0);
      } else {
        expect(renewal.status()).toBe(304);
      }
      // Some engines expose an empty stream for a 304. Check bytes without touching the UI response.
      const account = await renewal.request().headerValue('x-canevif-account');
      expect(account).toBeTruthy();
      const frameVersion = await renewal.request().headerValue('x-canevif-frame-projection');
      const textFormats = await renewal.request().headerValue('x-canevif-synced-text-formats');
      const highlights = await renewal.request().headerValue('x-canevif-text-highlights');
      const wire = await sharedReader.request.get(copiesPath, { headers: {
        'X-Canevif-Account': account, 'X-Canevif-Projection': 'compact', 'If-None-Match': tag,
        ...(frameVersion && { 'X-Canevif-Frame-Projection': frameVersion }),
        ...(textFormats && { 'X-Canevif-Synced-Text-Formats': textFormats }),
        ...(highlights && { 'X-Canevif-Text-Highlights': highlights }),
      } });
      expect(wire.status()).toBe(304);
      expect(wire.headers().etag).toBe(tag);
      expect(wire.headers()['cache-control']).toBe('no-store');
      expect((await wire.body()).byteLength).toBe(0);
      const started = readStarts.get(renewal.request());
      expect(started).toBeGreaterThan(previousStart);
      previousStart = started;
      await expectCurrentLabel(sharedReader, initial);
    }
    // The second renewal starts after the 6.5 s lease from the first request.
    expect(previousStart - firstStarted).toBeGreaterThan(6_500);
    expect(await sharedReader.evaluate(() => document.visibilityState)).toBe('visible');

    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, source.id, `${session.name}=${session.value}`);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    const change = { id: randomUUID(), kind: 'update', objectId: original.id, patch: { text: updated } };
    const changedCopyRead = waitForCopyRead(sharedReader, copiesPath, async response => {
      if (response.status() !== 200) return false;
      const { copies, materials } = await response.json();
      const copy = copies.find(item => item.id === copyId);
      return materials?.[copy?.material]?.content?.text === updated;
    });
    writer.send({ type: 'op', draftScope, op: change });
    const received = await writer.next(message => message.op?.id === change.id || message.opId === change.id);
    expect(received.type).toBe('op');

    const changed = await changedCopyRead;
    await expectCompactRequest(changed);
    expect(await changed.json()).toEqual(authorizedProjection(copyId, source, original, updated));
    expect(await changed.request().headerValue('if-none-match')).toBe(tag);
    expect(await changed.headerValue('cache-control')).toBe('no-store');
    const changedTag = await changed.headerValue('etag');
    expect(changedTag).toMatch(projectionTag);
    expect(changedTag).not.toBe(tag);
    await expectCurrentLabel(sharedReader, updated);
    await show(editor);
    await expectCurrentLabel(editor, updated);
    const canonical = await json(await editor.request.get(targetPath));
    expect(canonical.revision).toBe(revision);
    expect(canonical.objects).toHaveLength(1);
    expect(canonical.objects[0]).toMatchObject({ id: copyId, type: 'rect', text: placeholder });
    const raw = JSON.stringify(canonical.objects);
    for (const confidential of [initial, updated, original.id]) expect(raw).not.toContain(confidential);

    await button(editor, 'Options du tableau').click();
    await openExport(editor, 'Exporter en SVG');
    const [download] = await Promise.all([
      editor.waitForEvent('download'),
      button(editor, 'Exporter en SVG').click(),
    ]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${targetName}.svg`, browserName));
    const svg = await readFile(await download.path(), 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain(placeholder);
    for (const confidential of [initial, updated, original.id]) expect(svg).not.toContain(confidential);

    await openBoard(editor, objectRoute(targetId, copyId));
    await expectCurrentLabel(editor, updated);
    await showObjectProperties(editor);
    const horizontal = editor.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    await expect(horizontal).toBeEnabled();
    await expect(button(editor, 'Ouvrir l’original')).toBeVisible();
    await expect(editor.getByRole('textbox', { name: 'Texte de l’objet', exact: true })).toHaveCount(0);
    const newX = Math.round(canonical.objects[0].x) + 45;
    await horizontal.fill(String(newX));
    await horizontal.press('Tab');
    await expect.poll(async () => (await json(await editor.request.get(targetPath))).objects[0]?.x).toBe(newX);
    expect((await json(await owner.request.get(sourcePath))).objects[0]).toMatchObject({ id: original.id, x: original.x, text: updated });

    await show(sharedReader);
    await expectCurrentLabel(sharedReader, updated);
    const revokedCopyRead = waitForCopyRead(sharedReader, copiesPath, async response => {
      if (response.status() !== 200) return false;
      const { copies, materials } = await response.json();
      return materials?.length === 0 && copies.some(copy => copy.id === copyId && copy.material === undefined);
    });
    await json(await owner.request.delete(`${sourcePath}/share?email=${encodeURIComponent(sharedEmail)}`));
    const rechecked = await revokedCopyRead;
    await expectCompactRequest(rechecked);
    expect(await rechecked.json()).toEqual({ copies: [{ id: copyId }], materials: [] });
    expect(await rechecked.headerValue('cache-control')).toBe('no-store');
    const revokedTag = await rechecked.headerValue('etag');
    expect(revokedTag).toMatch(projectionTag);
    expect(revokedTag).not.toBe(changedTag);
    await expectCurrentLabel(sharedReader, placeholder);
    await expect(sharedReader.locator('#connection-status')).toContainText('En direct');
    expect((await json(await sharedReader.request.get(targetPath))).board.role).toBe('viewer');

    await show(editor);
    await expectCurrentLabel(editor, updated);
  } finally {
    await Promise.all([writer?.close(), ...contexts.map(context => context.close())]);
  }
});
