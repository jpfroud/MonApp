import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi } from './support.mjs';

const view = { x: 17.5, y: -11.25, zoom: 0.23 };
const tileSide = 1024;
const fillerTiles = [[-2, -1], [-1, -1], [0, -1], [1, 0], [-2, 0], [-1, 1], [0, 1], [1, 1]];

function rectangle(fields) {
  return { id: randomUUID(), type: 'rect', shape: 'rectangle', w: 110, h: 92, ...fields };
}

function scenePixels(canvas, points) {
  return canvas.evaluate((element, { view, points }) => {
    const context = element.getContext('2d');
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    return points.map(([x, y]) => {
      const pixelX = Math.floor((element.clientWidth / 2 + (x - view.x) * view.zoom) * ratio);
      const pixelY = Math.floor((element.clientHeight / 2 + (y - view.y) * view.zoom) * ratio);
      return Array.from(context.getImageData(pixelX, pixelY, 1, 1).data);
    });
  }, { view, points });
}

function sceneDigest(canvas) {
  return canvas.evaluate(async element => {
    const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
    const digest = await crypto.subtle.digest('SHA-256', pixels);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  });
}

test('remote position batches keep the canvas and outline consistent through mixed edits and recreated IDs', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1.25, reducedMotion: 'reduce' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Camille Déplacements'), registerByApi(reader, 'Lou Lecture')]);
    const moving = rectangle({ x: -812, y: 163, w: 152, h: 112, text: 'Repère mobile',
      fill: '#d52c5a', opacity: 0.64, layer: 4 });
    // The active search dims unmatched shapes, so include the sampled shapes in its results.
    const beneath = rectangle({ x: 205, y: 142, w: 150, h: 114, text: 'Repère arrière-plan', fill: '#2259bb', layer: 1 });
    const mixed = rectangle({ x: -730, y: -210, text: 'Repère couleur', fill: '#972425' });
    const reused = rectangle({ x: -610, y: -192, text: 'Repère ancien', fill: '#7b51b2' });
    const witness = rectangle({ x: 1210, y: -560, text: 'Repère témoin', fill: '#1cb48c' });
    const crowd = Array.from({ length: 16 }, (_, index) => rectangle({
      x: -1900 + index * 116, y: 756, w: 60, h: 75, fill: '#ec8d2a',
      text: index === 15 ? 'Repère dernier déplacement du lot' : undefined,
    }));
    const lastCrowd = crowd.at(-1);
    const fills = ['#eac654', '#72b8b1', '#8e9cd2'];
    const filler = fillerTiles.flatMap(([column, row]) => Array.from({ length: 40 }, (_, index) => rectangle({
      x: column * tileSide + 48 + (index % 8) * 112, y: row * tileSide + 75 + Math.floor(index / 8) * 130,
      w: 70, h: 79, fill: fills[index % fills.length],
    })));
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Positions distantes', objects: [moving, beneath, mixed, reused, witness, ...crowd, ...filler],
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const boardPath = `/api/boards/${board.id}`;
    expect((await page.request.put(`${boardPath}/start-view`, { data: view })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');

    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    expect(snapshot.objects).toHaveLength(341);
    const { draftScope } = snapshot;
    let revision = snapshot.revision;
    const update = (object, patch) => ({ id: randomUUID(), kind: 'update', objectId: object.id, patch });
    const commit = async op => {
      writer.send({ type: 'op', draftScope, op });
      const receipt = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      expect(receipt.type).toBe('op');
      expect(receipt.revision).toBe(++revision);
    };

    const canvas = reader.getByTestId('board-canvas');
    const outline = reader.locator('.outline-list li strong');
    async function openOutline() {
      await expect(reader.locator('#connection-status')).toContainText('En direct');
      await expect(reader.locator('.zoom-percent')).toHaveText('23%');
      await reader.getByRole('group', { name: 'Vues du tableau' }).getByRole('button', { name: 'Rechercher', exact: true }).click();
      await reader.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('Repère');
    }
    await reader.goto(`/?board=${board.id}`);
    await openOutline();
    const leadingLabels = [moving.text, beneath.text];
    const trailingLabels = [witness.text, lastCrowd.text];
    const initialOrder = [...leadingLabels, mixed.text, reused.text, ...trailingLabels];
    await expect(outline).toHaveText(initialOrder);

    const oldPoint = [-744, 215];
    const destination = [298, 211];
    const witnessPoint = [1262, -519];
    const witnessColor = [28, 180, 140, 255];
    await expect.poll(() => scenePixels(canvas, [destination, witnessPoint])).toEqual([[34, 89, 187, 255], witnessColor]);
    const [oldPixel] = await scenePixels(canvas, [oldPoint]);
    expect(oldPixel[0]).toBeGreaterThan(oldPixel[1] + 90);

    const operations = [update(moving, { x: 240, y: 172 }), ...crowd.map(object => update(object, { x: object.x + 24, y: 892 }))];
    writer.send({ type: 'op-batch', id: randomUUID(), draftScope, operations });
    const lastId = operations.at(-1).id;
    const lastMove = await writer.next(message => message.op?.id === lastId);
    revision += operations.length;
    expect(lastMove.revision).toBe(revision);
    await expect.poll(() => scenePixels(canvas, [[lastCrowd.x + 50, 935]])).toEqual([[236, 141, 42, 255]]);
    const [vacated, overlap, observedWitness] = await scenePixels(canvas, [oldPoint, destination, witnessPoint]);
    expect(vacated[3]).toBeLessThan(oldPixel[3]);
    for (const [channel, expected] of [149, 60, 125, 255].entries()) {
      expect(Math.abs(overlap[channel] - expected)).toBeLessThanOrEqual(3);
    }
    expect(observedWitness).toEqual(witnessColor);
    await expect(outline).toHaveText(initialOrder);

    const restyled = { x: -1200, y: -212, text: 'Repère recoloré', fill: '#30994f' };
    await commit(update(mixed, restyled));
    await expect(outline).toHaveText([...leadingLabels, restyled.text, reused.text, ...trailingLabels]);
    await expect.poll(() => scenePixels(canvas, [[-1145, -165]])).toEqual([[48, 153, 79, 255]]);

    await commit({ id: randomUUID(), kind: 'delete', objectId: reused.id });
    await expect(outline).toHaveText([...leadingLabels, restyled.text, ...trailingLabels]);
    const replacement = { ...reused, x: -400, text: 'Repère recréé', fill: '#c65d23' };
    await commit({ id: randomUUID(), kind: 'create', object: replacement });
    const finalOrder = [...leadingLabels, restyled.text, ...trailingLabels, replacement.text];
    await expect(outline).toHaveText(finalOrder);
    await expect.poll(() => scenePixels(canvas, [[-345, -145]])).toEqual([[198, 93, 35, 255]]);
    await commit(update(replacement, { x: -255 }));
    await expect.poll(() => scenePixels(canvas, [[-202, -145], witnessPoint])).toEqual([[198, 93, 35, 255], witnessColor]);
    await expect(outline).toHaveText(finalOrder);
    const current = await reader.request.get(boardPath);
    expect(current.status()).toBe(200);
    expect((await current.json()).revision).toBe(revision);
    const incrementalDigest = await sceneDigest(canvas);

    await reader.reload();
    await openOutline();
    await expect(outline).toHaveText(finalOrder);
    await expect.poll(() => sceneDigest(canvas)).toBe(incrementalDigest);
  } finally {
    await Promise.all([writer?.close(), readerContext.close()]);
  }
});

test('rejected optimistic delete and undo restore canonical outline order before the next position update', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Camille Annulation');
  const first = rectangle({ x: -170, y: -46, text: 'Première forme', fill: '#6798d8' });
  const second = rectangle({ x: 35, y: -46, text: 'Seconde forme', fill: '#1cb48c' });
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Ordre des formes', objects: [first, second],
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const boardPath = `/api/boards/${board.id}`;
  expect((await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);

  const held = [];
  await page.routeWebSocket(url => url.pathname === boardPath + '/live', route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const input = JSON.parse(String(message));
      const op = input.type === 'op' ? input.op : undefined;
      if ((op?.kind === 'delete' && op.objectId === first.id) || (op?.kind === 'create' && op.object.id === first.id)) {
        held.push({ kind: op.kind, reject: () => route.send(JSON.stringify({
          type: 'error', opId: op.id, code: 'object_locked', message: 'Modification refusée par la recette.',
        })) });
        return;
      }
      server.send(message);
    });
  });

  await page.goto(`/?board=${board.id}`);
  const status = page.locator('#connection-status');
  await expect(status).toHaveText('En direct');
  await page.getByRole('group', { name: 'Vues du tableau' }).getByRole('button', { name: 'Rechercher', exact: true }).click();
  const outline = page.locator('.outline-list');
  const labels = outline.locator('li strong');
  const initialOrder = [first.text, second.text];
  await expect(labels).toHaveText(initialOrder);
  await outline.getByRole('button', { name: /^Première forme/ }).click();
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Delete');
  await expect.poll(() => held.map(operation => operation.kind)).toEqual(['delete']);
  await expect(labels).toHaveText([second.text]);
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(() => held.map(operation => operation.kind)).toEqual(['delete', 'create']);
  await expect(labels).toHaveText([second.text, first.text]);
  await expect(status).toHaveText('Synchronisation');

  // Finishing the delete first leaves the recreated object visible, but changes its order.
  for (const operation of held) operation.reject();
  await expect(status).toHaveText('En direct');
  await expect(labels).toHaveText(initialOrder);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const beforeMove = await sceneDigest(canvas);

  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
  expect(Boolean(session)).toBe(true);
  const writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
  try {
    await writer.open;
    const snapshot = await writer.next(message => message.type === 'snapshot');
    expect(snapshot.objects.map(object => object.id)).toEqual([first.id, second.id]);
    const move = { id: randomUUID(), kind: 'update', objectId: second.id, patch: { x: 105, y: 28 } };
    writer.send({ type: 'op', draftScope: snapshot.draftScope, op: move });
    const receipt = await writer.next(message => message.op?.id === move.id || message.opId === move.id);
    expect(receipt.type).toBe('op');
    expect(receipt.revision).toBe(snapshot.revision + 1);
    await expect.poll(() => sceneDigest(canvas)).not.toBe(beforeMove);
    await expect(labels).toHaveText(initialOrder);
  } finally {
    await writer.close();
  }
});
