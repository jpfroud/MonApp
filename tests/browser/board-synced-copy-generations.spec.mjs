import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { createBoardByApi, grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

const originalLabel = 'Quartz';
const delayedLabel = 'Ambre';
const ordinaryLabel = 'Agate';
const names = [originalLabel, delayedLabel, ordinaryLabel];

function observeReader({ path, names }) {
  const prototype = CanvasRenderingContext2D.prototype;
  const clear = prototype.clearRect;
  const fill = prototype.fillText;
  prototype.clearRect = function (...args) {
    const result = Reflect.apply(clear, this, args);
    if (this.canvas.dataset.testid === 'board-canvas') this.canvas.dataset.generationLabels = '0';
    return result;
  };
  prototype.fillText = function (...args) {
    const result = Reflect.apply(fill, this, args);
    const { dataset } = this.canvas;
    if (dataset.testid === 'board-canvas') {
      const index = names.indexOf(args[0]);
      if (index !== -1) dataset.generationLabels = String(Number(dataset.generationLabels ?? 0) | (1 << index));
      if (index === 1) dataset.delayedPaints = String(Number(dataset.delayedPaints ?? 0) + 1);
    }
    return result;
  };

  const reads = [];
  window.syncedGenerationReads = reads;
  const fetch = window.fetch;
  window.fetch = function (...args) {
    const [input, options] = args;
    const pending = Reflect.apply(fetch, this, args);
    if (typeof input === 'string' && new URL(input, location.href).pathname === path && options?.signal) {
      const result = { done: false, status: null, aborted: null };
      reads.push(result);
      options.signal.addEventListener('abort', () => { result.aborted = options.signal.reason?.name ?? 'AbortError'; }, { once: true });
      void pending.then(response => { result.status = response.status; result.done = true; }, () => { result.done = true; });
    }
    return pending;
  };
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('a late linked projection cannot repaint an ordinary object recreated under the same id', async ({ page: owner, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block', viewport: { width: 1160, height: 760 } });
  const releaseOld = Promise.withResolvers();
  const releaseNew = Promise.withResolvers();
  const sourceCommitted = Promise.withResolvers();
  const attemptedDelivery = Promise.withResolvers();
  const writers = [];
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Noa propriétaire'), registerByApi(reader, 'Camille lecture')]);
    const { user: ownerUser } = await json(await owner.request.get('/api/auth/me'));
    const { user: readerUser } = await json(await reader.request.get('/api/auth/me'));
    const original = { id: randomUUID(), type: 'sticky', text: originalLabel, x: -90, y: -55, w: 210, h: 110, fill: '#bde9e1' };
    const { board: source } = await json(await owner.request.post('/api/boards/import', { data: {
      name: 'Origine du témoin', objects: [original],
    } }), 201);
    const targetId = await createBoardByApi(owner, 'Cible du témoin');
    const targetPath = `/api/boards/${targetId}`;
    const copiesPath = `${targetPath}/synced-copies`;
    await Promise.all([grantByApi(owner, source.id, readerEmail, 'viewer'), grantByApi(owner, targetId, readerEmail, 'viewer')]);
    const { draftScope } = await json(await owner.request.get(targetPath));
    const { copyId, revision } = await json(await owner.request.post(copiesPath, {
      headers: { 'X-MonApp-Account': ownerUser.id }, data: {
        id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: original.x, y: original.y,
      },
    }), 201);

    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    async function writer(boardId) {
      const live = connectBoard(baseURL, boardId, `${session.name}=${session.value}`);
      writers.push(live);
      await live.open;
      const snapshot = await live.next(message => message.type === 'snapshot');
      return async operation => {
        const op = { id: randomUUID(), ...operation };
        live.send({ type: 'op', draftScope: snapshot.draftScope, op });
        const event = await live.next(message => message.opId === op.id || message.op?.id === op.id);
        expect(event.type).toBe('op');
        return event.revision;
      };
    }
    const [writeSource, writeTarget] = await Promise.all([writer(source.id), writer(targetId)]);

    let armed = false;
    let routed = 0;
    let heldIndex;
    let heldRequest;
    let heldPayload;
    let gateFailure;
    let deliveryFailure;
    const finishedRequests = new WeakSet();
    reader.on('requestfinished', request => finishedRequests.add(request));
    await reader.addInitScript(observeReader, { path: copiesPath, names });
    await reader.route(url => url.pathname === copiesPath, async route => {
      if (route.request().method() !== 'GET') return route.fallback();
      const index = routed++;
      if (!armed) return route.continue();
      if (heldIndex !== undefined) {
        await releaseNew.promise;
        await route.continue().catch(() => {});
        return;
      }
      heldIndex = index;
      heldRequest = route.request();
      await sourceCommitted.promise;
      try {
        const response = await route.fetch({ timeout: 5_000 });
        heldPayload = { status: response.status(), format: await route.request().headerValue('x-monapp-projection'), body: await response.json() };
        await releaseOld.promise;
        try { await route.fulfill({ response }); }
        catch (error) { deliveryFailure = error; }
      } catch (error) {
        gateFailure = error;
        await route.abort().catch(() => {});
      } finally {
        attemptedDelivery.resolve();
      }
    });

    await reader.bringToFront();
    await reader.goto(`/?board=${targetId}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => reader.evaluate(() => document.visibilityState)).toBe('visible');
    const plan = reader.getByRole('group', { name: 'Vues du tableau' }).getByRole('button', { name: 'Rechercher', exact: true });
    await plan.click();
    const outline = reader.locator('.outline-list');
    await outline.getByText(originalLabel, { exact: true }).click();
    const canvas = reader.getByTestId('board-canvas');
    await expect(canvas).toHaveAttribute('data-generation-labels', '1');
    await reader.getByRole('button', { name: 'Voir les copies liées', exact: true }).click();
    const navigation = reader.getByRole('dialog', { name: 'Copies liées', exact: true });
    await expect(navigation.getByRole('region', { name: 'Original', exact: true })
      .getByRole('button', { name: source.name, exact: true })).toBeVisible();

    armed = true;
    await writeSource({ kind: 'update', objectId: original.id, patch: { text: delayedLabel } });
    sourceCommitted.resolve();
    await expect.poll(() => Boolean(heldPayload || gateFailure), { timeout: 11_000 }).toBe(true);
    expect(gateFailure).toBeUndefined();
    expect(heldPayload).toEqual({
      status: 200, format: 'compact', body: {
        copies: [{ id: copyId, material: 0 }],
        materials: [{ source: { boardId: source.id, objectId: original.id }, content: {
          type: original.type, text: delayedLabel, fill: original.fill,
        } }],
      },
    });
    expect(await navigation.isVisible()).toBe(true);

    expect(await writeTarget({ kind: 'delete', objectId: copyId })).toBe(revision + 1);
    const ordinary = { id: copyId, type: 'rect', x: original.x, y: original.y, w: original.w, h: original.h, text: ordinaryLabel };
    expect(await writeTarget({ kind: 'create', object: ordinary })).toBe(revision + 2);
    await expect(navigation).toHaveCount(0);
    await expect(canvas).toHaveAttribute('data-generation-labels', '4');

    releaseOld.resolve();
    await attemptedDelivery.promise;
    const observedRead = () => reader.evaluate(index => window.syncedGenerationReads[index], heldIndex);
    await expect.poll(async () => (await observedRead())?.done).toBe(true);
    const transfer = await observedRead();
    if (deliveryFailure) expect(transfer.aborted).toBe('AbortError');
    expect(transfer.aborted).not.toBe('TimeoutError');
    if (!transfer.aborted) {
      expect(transfer.status).toBe(200);
      await expect.poll(() => finishedRequests.has(heldRequest)).toBe(true);
    }
    await reader.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(canvas).toHaveAttribute('data-generation-labels', '4');
    expect(await canvas.getAttribute('data-delayed-paints')).toBeNull();
    await plan.click();
    await expect(outline.getByText(ordinaryLabel, { exact: true })).toBeVisible();
    await expect(outline.getByText('Copie liée', { exact: true })).toHaveCount(0);
    expect(await canvas.getAttribute('data-delayed-paints')).toBeNull();

    releaseNew.resolve();
    expect(await json(await reader.request.get(copiesPath, { headers: { 'X-MonApp-Account': readerUser.id } }))).toEqual({ copies: [] });
  } finally {
    sourceCommitted.resolve();
    releaseOld.resolve();
    releaseNew.resolve();
    await Promise.allSettled([...writers.map(live => live.close()), context.close()]);
  }
});
