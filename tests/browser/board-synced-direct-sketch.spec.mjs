import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApi, searchChoice, searchFamily, openExport, showObjectProperties } from './support.mjs';

const sketchInk = '#23475a';
const neutral = 'Copie liée';
const button = (where, name) => where.getByRole('button', { name, exact: true });

function observeSketch({ label, neutralLabel, ink }) {
  const prototype = CanvasRenderingContext2D.prototype;
  const { clearRect, fillText, beginPath, moveTo, lineTo, stroke } = prototype;
  const frames = new WeakMap();
  prototype.clearRect = function (...args) {
    const result = Reflect.apply(clearRect, this, args);
    if (this.canvas.dataset.testid === 'board-canvas') {
      frames.set(this.canvas, { path: [], strokes: [] });
      this.canvas.dataset.directSketch = '[]';
      this.canvas.dataset.directSketchLabel = '';
    }
    return result;
  };
  prototype.fillText = function (...args) {
    if (frames.has(this.canvas) && (args[0] === label || args[0] === neutralLabel)) {
      this.canvas.dataset.directSketchLabel = args[0];
    }
    return Reflect.apply(fillText, this, args);
  };
  prototype.beginPath = function (...args) {
    const frame = frames.get(this.canvas);
    if (frame) frame.path = [];
    return Reflect.apply(beginPath, this, args);
  };
  prototype.moveTo = function (...args) {
    frames.get(this.canvas)?.path.push(args);
    return Reflect.apply(moveTo, this, args);
  };
  prototype.lineTo = function (...args) {
    frames.get(this.canvas)?.path.push(args);
    return Reflect.apply(lineTo, this, args);
  };
  prototype.stroke = function (...args) {
    const frame = frames.get(this.canvas);
    if (frame && this.strokeStyle === ink) {
      frame.strokes.push(frame.path);
      this.canvas.dataset.directSketch = JSON.stringify(frame.strokes);
    }
    return Reflect.apply(stroke, this, args);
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

async function expectSketchProjection(response, copyId, source, original, sketch) {
  expect(await response.request().headerValue('x-canevif-projection')).toBe('compact');
  expect(await response.request().headerValue('x-canevif-frame-projection')).toBe('11');
  expect(await response.headerValue('cache-control')).toBe('no-store');
  const { copies, materials } = await response.json();
  expect(copies).toEqual([{ id: copyId, material: 0 }]);
  expect(materials).toEqual([{
    source: { boardId: source, objectId: original.id },
    content: { type: 'sticky', text: original.text, fontSize: original.fontSize, stickySketch: sketch },
  }]);
}

async function expectPaint(canvas, label, strokes) {
  await expect(canvas).toHaveAttribute('data-direct-sketch-label', label, { timeout: 16_000 });
  await expect(canvas).toHaveAttribute('data-direct-sketch', JSON.stringify(strokes));
}

test('a directly linked sticky sketch updates in Canvas and disappears when source access is revoked',
  async ({ page: owner, browser, baseURL }, testInfo) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 1260, height: 820 },
      reducedMotion: 'reduce', serviceWorkers: 'block' });
    let writer;
    try {
      const original = { id: randomUUID(), type: 'sticky', text: 'Cap azur', fontSize: 18, x: -113, y: -62, w: 140, h: 100,
        stickySketch: [[[250, 200], [750, 800]]] };
      const updatedSketch = [[[200, 700], [800, 300]]];
      await context.addInitScript(observeSketch, { label: original.text, neutralLabel: neutral, ink: sketchInk });
      const reader = await context.newPage();
      const [, email] = await Promise.all([registerByApi(owner, 'Sacha Original'), registerByApi(reader, 'Camille Destination')]);
      const { user } = await json(await owner.request.get('/api/auth/me'));
      const { board: source } = await json(await owner.request.post('/api/boards/import', {
        data: { name: 'Source du croquis lié', objects: [original] },
      }), 201);
      const target = await createBoardByApi(owner, 'Croquis lié');
      const sourcePath = `/api/boards/${source.id}`;
      const targetPath = `/api/boards/${target}`;
      const copiesPath = targetPath + '/synced-copies';
      await Promise.all([grantByApi(owner, source.id, email, 'viewer'), grantByApi(owner, target, email, 'editor')]);
      await json(await owner.request.put(targetPath + '/start-view', { data: { x: 0, y: 0, zoom: 1 } }));
      const { draftScope } = await json(await owner.request.get(targetPath));
      const { copyId } = await json(await owner.request.post(copiesPath, {
        headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': 'fr' },
        data: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: -70, y: -160 },
      }), 201);
      const persisted = await json(await reader.request.get(targetPath));
      expect(persisted.objects).toMatchObject([{ id: copyId, type: 'rect', text: neutral }]);
      expect(persisted.objects[0]).not.toHaveProperty('stickySketch');

      await reader.bringToFront();
      const opening = waitForProjection(reader, copiesPath);
      await reader.goto(`/?board=${target}#object=${copyId}`);
      await expect(reader.locator('#connection-status')).toContainText('En direct');
      await expectSketchProjection(await opening, copyId, source.id, original, original.stickySketch);
      const canvas = reader.getByTestId('board-canvas');
      const property = reader.locator('.property-object');
      await expectPaint(canvas, original.text, [[[-35, -140], [35, -80]]]);
      await showObjectProperties(reader);
      await expect(button(reader, 'Ouvrir l’original')).toBeVisible();
      await expect(property.getByText('Post-it', { exact: true })).toBeVisible();
      await expect(property.getByText('Copie liée', { exact: true })).toBeVisible();

      await reader.keyboard.press('Control+f');
      const search = reader.getByRole('searchbox', { name: 'Rechercher un objet' });
      await expect(search).toBeFocused();
      await search.fill(original.text);
      const result = reader.locator('.outline-row').filter({ hasText: original.text });
      await expect(result).toHaveCount(1);
      await expect(result).toContainText('Post-it');
      const type = searchChoice(reader, 'Type', 'Post-it');
      const yellow = searchChoice(reader, 'Couleur', 'Jaune');
      await expect(type).toHaveAccessibleName('Post-it, 1 objet');
      // La copie est comptée comme son original, jamais comme la forme qui la porte.
      await expect(searchFamily(reader, 'Type').locator('button[aria-pressed]')).toHaveCount(1);
      await type.click();
      await expect(yellow).toHaveAccessibleName('Jaune, 1 objet');
      await yellow.click();
      await button(reader, 'Remplacer du texte').click();
      await expect(result).toHaveCount(1);
      await expect(button(reader, 'Tout remplacer')).toBeDisabled();
      await button(reader, 'Remplacer du texte').click();
      await button(result, `${original.text} Post-it`).click({ timeout: 5000 });
      await showObjectProperties(reader);
      await expect(button(reader, 'Ouvrir l’original')).toBeVisible();

      const cookie = (await owner.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
      expect(cookie).toBeTruthy();
      writer = connectBoard(baseURL, source.id, `${cookie.name}=${cookie.value}`, [['account', user.id]]);
      await writer.open;
      const snapshot = await writer.next(message => message.type === 'snapshot');
      const updated = waitForProjection(reader, copiesPath, async response => {
        const { materials } = await response.json();
        return materials?.[0]?.content?.stickySketch?.[0]?.[0]?.[0] === updatedSketch[0][0][0];
      });
      const op = { id: randomUUID(), kind: 'update', objectId: original.id, patch: { stickySketch: updatedSketch },
        expectedFrameLayout: { x: original.x, y: original.y, parentId: null,
          stickySketch: { observedRevision: snapshot.revision, strokes: original.stickySketch } } };
      writer.send({ type: 'op', draftScope: snapshot.draftScope, op });
      expect((await writer.next(message => message.op?.id === op.id || message.opId === op.id)).type).toBe('op');
      await expectSketchProjection(await updated, copyId, source.id, original, updatedSketch);
      await expectPaint(canvas, original.text, [[[-42, -90], [42, -130]]]);
      await reader.screenshot({ path: testInfo.outputPath('croquis-lie-autorise.png') });

      await button(reader, 'Options du tableau').click();
      const menu = await openExport(reader, 'Exporter en SVG');
      const [download] = await Promise.all([reader.waitForEvent('download', { timeout: 10_000 }),
        button(menu, 'Exporter en SVG').click()]);
      const svg = await readFile(await download.path(), 'utf8');
      expect(svg).toContain(neutral);
      for (const hidden of [original.text, source.id, original.id, sketchInk]) expect(svg).not.toContain(hidden);

      await reader.keyboard.press('Control+f');
      await search.fill(original.text);
      await expect(result).toHaveCount(1);
      const masked = waitForProjection(reader, copiesPath, async response => (await response.json()).materials?.length === 0);
      await json(await owner.request.delete(sourcePath + '/share?email=' + encodeURIComponent(email)));
      const revoked = await masked;
      expect(await revoked.request().headerValue('x-canevif-frame-projection')).toBe('11');
      expect(await revoked.json()).toEqual({ copies: [{ id: copyId }], materials: [] });
      await expectPaint(canvas, neutral, []);
      await expect(result).toHaveCount(0);
      await expect(reader.getByText('Aucun objet correspondant.')).toBeVisible();
      await expect(type).toHaveAccessibleName('Post-it, 0 objet');
      await type.click();
      await expect(searchFamily(reader, 'Type')).toHaveCount(0);
      await expect(yellow).toHaveAccessibleName('Jaune, 0 objet');
      await expect(searchFamily(reader, 'Couleur').locator('button[aria-pressed]')).toHaveCount(1);
      await yellow.click();
      await expect(searchFamily(reader, 'Couleur')).toHaveCount(0);
      await search.fill(neutral);
      await expect(reader.locator('.outline-row')).toHaveCount(1);
      await expect(button(reader.locator('.outline-row'), neutral)).toBeVisible();
      await button(reader.locator('.outline-row'), neutral).click({ timeout: 5000 });
      await showObjectProperties(reader);
      await expect(button(reader, 'Ouvrir l’original')).toHaveCount(0);
      await expect(property.getByText('Post-it', { exact: true })).toHaveCount(0);
      await expect(property.getByText('Copie liée', { exact: true })).toBeVisible();
      await expect(reader.locator('#connection-status')).toContainText('En direct');
      const final = await json(await reader.request.get(targetPath));
      expect(final.revision).toBe(persisted.revision);
      expect(final.objects).toEqual(persisted.objects);
    } finally { await Promise.all([writer?.close(), context.close()]); }
  });
