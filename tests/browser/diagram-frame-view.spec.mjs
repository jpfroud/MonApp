import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, setCanvasWheelMode } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const outline = view => view.getByRole('region', { name: 'Plan du diagramme', exact: true });
const viewport = view => view.getByRole('main', { name: 'Consultation du diagramme', exact: true });
const boardZoom = view => view.getByRole('button', { name: /^Niveau de zoom/ });
const frame = (text, x, frameParentId) => ({
  id: randomUUID(), type: 'frame', text, x, y: 0, w: 420, h: 320, ...(frameParentId && { frameParentId }),
});
const shape = (text, x, frameParentId) => ({
  id: randomUUID(), type: 'rect', text, x, y: 80, w: 130, h: 60, ...(frameParentId && { frameParentId }),
});

async function importedBoard(view, objects) {
  const response = await view.request.post('/api/boards/import', { data: { name: 'Vue locale de la branche', objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

async function selectObject(view, title) {
  await button(view, 'Rechercher').press('Enter');
  const plan = view.getByRole('complementary', { name: 'Plan du tableau', exact: true });
  await plan.getByRole('button').filter({ hasText: title }).press('Enter');
}

async function selectFrame(view, title) {
  await selectObject(view, title);
  await expect(button(view, 'Ouvrir le diagramme')).toBeVisible();
}

async function openFrame(view, title) {
  await selectFrame(view, title);
  await button(view, 'Ouvrir le diagramme').press('Enter');
  await expect(view.getByRole('heading', { name: title, exact: true })).toBeFocused();
}

async function liveFor(context, baseURL, boardId) {
  const session = (await context.cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
  expect(Boolean(session)).toBe(true);
  const live = connectBoard(baseURL, boardId, session.name + '=' + session.value);
  await live.open;
  return { live, snapshot: await live.next(frame => frame.type === 'snapshot') };
}

async function write(live, scope, operation) {
  const op = { id: randomUUID(), ...operation };
  live.send({ type: 'op', draftScope: scope, op });
  const result = await live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
  expect(result.type).toBe('op');
  return result.revision;
}

test('the owner consults a live branch without sending camera, cursor or write messages', async ({ page, context, browser, baseURL }) => {
  const colleagueContext = await browser.newContext({ baseURL });
  let live;
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const colleague = await colleagueContext.newPage();
    const [, address] = await Promise.all([registerByApi(page, 'Camille Diagramme'), registerByApi(colleague, 'Alex Concurrent')]);
    const root = frame('Flux de livraison', 0);
    const childFrame = { ...frame('Contrôle qualité', 35, root.id), y: 30, w: 285, h: 220 };
    const child = shape('Préparation', 70, childFrame.id);
    const overlapping = shape('Objet hors branche superposé', 70);
    const unrelated = shape('Objet très éloigné', 1100);
    const boardId = await importedBoard(page, [root, childFrame, child, overlapping, unrelated]);
    const endpoint = '/api/boards/' + boardId;
    await grantByApi(page, boardId, address, 'editor');
    const remote = await liveFor(colleagueContext, baseURL, boardId);
    live = remote.live;
    let record = false;
    const sent = [];
    await page.routeWebSocket(url => url.pathname === endpoint + '/live', downstream => {
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        if (record) sent.push(JSON.parse(String(wire)).type);
        upstream.send(wire);
      });
    });

    await page.goto('/?board=' + boardId);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openFrame(page, root.text);
    record = true;
    await expect(button(outline(page), childFrame.text)).toBeVisible();
    await expect(button(outline(page), overlapping.text)).toHaveCount(0);
    await expect(button(outline(page), unrelated.text)).toHaveCount(0);
    await expect(button(page, 'Partager')).toHaveCount(0);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toHaveCount(0);

    const row = button(outline(page), child.text);
    await row.press('Enter');
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    const canvas = viewport(page).getByTestId('board-canvas');
    await canvas.hover();
    await canvas.press('Delete');
    const zoom = button(page, 'Ajuster le diagramme à l’écran');
    const beforeZoom = await zoom.innerText();
    await button(page, 'Agrandir le diagramme').click();
    await expect(zoom).not.toHaveText(beforeZoom);

    const revision = await write(live, remote.snapshot.draftScope, { kind: 'update', objectId: child.id, patch: { text: 'Préparation vérifiée' } });
    await expect(button(outline(page), 'Préparation vérifiée')).toHaveAttribute('aria-pressed', 'true');
    const state = await (await page.request.get(endpoint)).json();
    expect(state.revision).toBe(revision);
    expect(state.objects.some(object => object.id === overlapping.id)).toBe(true);
    expect(sent.filter(type => ['view', 'presence', 'op', 'ops', 'batch', 'op-batch'].includes(type))).toEqual([]);
    record = false;
    await page.keyboard.press('Escape');
    await expect(button(page, 'Ouvrir le diagramme')).toBeFocused();

  } finally {
    await live?.close();
    await colleagueContext.close();
  }
});

test('the board camera returns to the previous center and zoom on both exits', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Alix Caméra');
  const root = frame('Cadre de navigation', 90);
  const witness = shape('Repère du tableau complet', 760);
  const boardId = await importedBoard(page, [root, witness]);
  const endpoint = '/api/boards/' + boardId;
  expect((await page.request.put(endpoint + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);

  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== endpoint + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  const latest = () => views.at(-1);
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await setCanvasWheelMode(page, 'trackpad');
  await selectFrame(page, root.text);
  await expect.poll(() => latest()?.zoom).toBeGreaterThan(0);

  const zoomBefore = latest().zoom;
  await button(page, 'Augmenter le zoom').click();
  await expect.poll(() => latest()?.zoom).toBeGreaterThan(zoomBefore);
  const zoomedCamera = latest();
  await page.getByTestId('board-canvas').hover();
  await page.mouse.wheel(81, 137);
  await expect.poll(() => Math.abs(latest().y - zoomedCamera.y)).toBeGreaterThan(10);
  expect(Math.abs(latest().x - zoomedCamera.x)).toBeGreaterThan(10);

  for (const exit of [
    async () => {
      // WebKit can leave the document body focused after clicking a zoom button.
      await page.evaluate(() => document.activeElement?.blur());
      await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
      await page.keyboard.press('Escape');
    },
    () => button(page, 'Revenir au tableau').click(),
  ]) {
    const savedCamera = latest();
    const enter = button(page, 'Ouvrir le diagramme');
    await enter.press('Enter');
    const localZoom = button(page, 'Ajuster le diagramme à l’écran');
    await expect(localZoom).toBeVisible();
    const zoomLabel = await localZoom.innerText();
    await button(page, 'Réduire le diagramme').click();
    await expect(localZoom).not.toHaveText(zoomLabel);

    const sentBeforeExit = views.length;
    await exit();
    await expect(enter).toBeFocused();
    await expect.poll(() => views.length).toBeGreaterThan(sentBeforeExit);
    expect(latest().x).toBeCloseTo(savedCamera.x, 5);
    expect(latest().y).toBeCloseTo(savedCamera.y, 5);
    expect(latest().zoom).toBeCloseTo(savedCamera.zoom, 5);
    await expect(boardZoom(page)).toHaveText(Math.round(savedCamera.zoom * 100) + '%');
  }
});

test('the diagram keeps the confirmed position until a held local move is accepted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Noa Confirmation');
  const root = frame('Cadre de confirmation', 0);
  const object = { ...shape('Déplacement à confirmer', 60, root.id), shape: 'rectangle', fill: '#07a270' };
  const boardId = await importedBoard(page, [root, object]);
  const endpoint = '/api/boards/' + boardId;
  const finalX = 250;

  let releaseMove;
  await page.routeWebSocket(url => url.pathname === endpoint + '/live', downstream => {
    const upstream = downstream.connectToServer();
    downstream.onMessage(wire => {
      const input = JSON.parse(String(wire));
      if (input.type === 'op' && input.op.kind === 'update' && input.op.objectId === object.id && input.op.patch.x === finalX) {
        releaseMove = () => upstream.send(wire);
        return;
      }
      upstream.send(wire);
    });
  });
  const persistedX = async () => {
    const response = await page.request.get(endpoint);
    expect(response.status()).toBe(200);
    return (await response.json()).objects.find(item => item.id === object.id).x;
  };

  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await selectObject(page, object.text);
  const x = page.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
  await x.fill(String(finalX));
  await x.press('Tab');
  await expect.poll(() => typeof releaseMove).toBe('function');
  await expect(page.locator('#connection-status')).toContainText('Synchronisation');
  await expect(x).toHaveValue(String(finalX));
  expect(await persistedX()).toBe(object.x);

  await openFrame(page, root.text);
  const canvas = viewport(page).getByTestId('board-canvas');
  // Measure the solid shape on the real surface. It stays within the fixed frame on both sides.
  const colorCenter = () => canvas.evaluate(surface => {
    const { width, height } = surface;
    const rgba = surface.getContext('2d').getImageData(0, 0, width, height).data;
    let count = 0;
    let totalX = 0;
    for (let index = 0; index < rgba.length; index += 4) {
      if (rgba[index] !== 7 || rgba[index + 1] !== 162 || rgba[index + 2] !== 112) continue;
      totalX += (index / 4) % width;
      count++;
    }
    return count ? totalX / count / width : null;
  });
  await expect.poll(async () => (await colorCenter()) ?? 1).toBeLessThan(0.5);
  const previous = await colorCenter();
  expect(typeof previous).toBe('number');
  releaseMove();
  await expect.poll(persistedX).toBe(finalX);
  await expect.poll(colorCenter).toBeGreaterThan(previous + 0.1);
});

test('a reader leaves consultation and recovers focus on reconnect, removal and revocation', async ({ page, context, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let live;
  try {
    const reader = await readerContext.newPage();
    const [, address] = await Promise.all([registerByApi(page, 'Lou Cadres'), registerByApi(reader, 'Noa Lecteur')]);
    const root = frame('Cadre consultable', 0);
    const second = frame('Cadre avant retrait', 560);
    const boardId = await importedBoard(page, [root, second]);
    const endpoint = '/api/boards/' + boardId;
    await grantByApi(page, boardId, address, 'viewer');
    const owner = await liveFor(context, baseURL, boardId);
    live = owner.live;
    let readerSocket;
    let connections = 0;
    await reader.routeWebSocket(url => url.pathname === endpoint + '/live', downstream => {
      readerSocket = downstream;
      connections++;
      downstream.connectToServer();
    });
    await reader.goto('/?board=' + boardId);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await openFrame(reader, root.text);
    await expect(viewport(reader)).toBeVisible();
    await readerSocket.close({ code: 4001, reason: 'Reconnecter la recette' });
    await expect(viewport(reader)).toHaveCount(0);
    await expect(reader.getByTestId('board-canvas')).toBeFocused();
    await expect.poll(() => connections).toBe(2);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    await openFrame(reader, root.text);
    await write(live, owner.snapshot.draftScope, { kind: 'delete', objectId: root.id });
    await expect(viewport(reader)).toHaveCount(0);
    await expect(button(reader, 'Ouvrir le diagramme')).toHaveCount(0);
    await expect(reader.getByRole('main', { name: /^Tableau / })).toBeVisible();
    await expect(reader.getByTestId('board-canvas')).toBeFocused();

    await openFrame(reader, second.text);
    const revoked = await page.request.delete(endpoint + '/share?email=' + encodeURIComponent(address));
    expect(revoked.ok()).toBe(true);
    await expect(viewport(reader)).toHaveCount(0);
    await expect(reader.getByRole('alert')).toHaveText('Vous n’avez plus accès à ce tableau.');
    await expect(button(reader, 'Mes tableaux')).toBeFocused();
  } finally {
    await live?.close();
    await readerContext.close();
  }
});
