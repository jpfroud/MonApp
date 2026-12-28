import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { grantByApi, registerByApi, selectFromSearch } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const outline = view => view.getByRole('region', { name: 'Plan du diagramme', exact: true });
const viewport = view => view.getByRole('main', { name: 'Consultation du diagramme', exact: true });
const moves = view => view.getByRole('group', { name: 'Déplacer la forme', exact: true });
const moveStatus = view => view.getByRole('region', { name: 'Propriétés du diagramme' }).getByRole('status');

async function freshDiagram(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Alix Diagramme');
  const root = { id: randomUUID(), type: 'frame', text: 'Zone déplaçable', x: 0, y: 0, w: 480, h: 360 };
  const nested = { id: randomUUID(), type: 'frame', text: 'Sous-zone', x: 205, y: 32, w: 248, h: 292, frameParentId: root.id };
  const shape = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Forme sélectionnable',
    x: 50, y: 104, w: 108, h: 82, frameParentId: root.id, fill: '#07a270' };
  const locked = { ...shape, id: randomUUID(), text: 'Forme verrouillée', x: 50, y: 230, fill: '#115ac8', locked: true };
  const nestedShape = { ...shape, id: randomUUID(), text: 'Forme imbriquée', x: 260, y: 105, frameParentId: nested.id, fill: '#115ac8' };
  const connector = { id: randomUUID(), type: 'connector', text: 'Connexion directe',
    x: 105, y: 145, w: 208, h: 1, fromId: shape.id, toId: nestedShape.id, frameParentId: root.id };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Recette du diagramme', objects: [root, nested, shape, locked, nestedShape, connector] },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  return { root, shape, locked, nestedShape, connector, board, endpoint: '/api/boards/' + board.id };
}

async function boardState(view, endpoint) {
  const response = await view.request.get(endpoint);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openDiagram(view, scene) {
  await selectFromSearch(view, scene.root.text, { properties: true, input: 'keyboard' });
  await button(view, 'Ouvrir le diagramme').press('Enter');
  await expect(viewport(view)).toBeVisible();
}

function selectedColorCenter(view) {
  return viewport(view).getByTestId('board-canvas').evaluate(surface => {
    const { width, height } = surface;
    const rgba = surface.getContext('2d').getImageData(0, 0, width, height).data;
    let count = 0;
    let totalX = 0;
    for (let index = 0; index < rgba.length; index += 4) {
      if (rgba[index] !== 7 || rgba[index + 1] !== 162 || rgba[index + 2] !== 112) continue;
      totalX += (index / 4) % width;
      count++;
    }
    return count ? totalX / count / width : 0;
  });
}

function draftsFor(view, boardId) {
  return view.evaluate(async boardId => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('canevif-drafts');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('operations').objectStore('operations').getAll();
        request.onsuccess = () => resolve(request.result.filter(row => row.boardId === boardId).length);
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  }, boardId);
}

test('the keyboard move stays confirmed-only and guarded through undo and redo', async ({ page }) => {
  const scene = await freshDiagram(page);
  const { board, endpoint, shape } = scene;
  const before = await boardState(page, endpoint);
  const submitted = [];
  let release;
  await page.routeWebSocket(url => url.pathname === endpoint + '/live', downstream => {
    const upstream = downstream.connectToServer();
    downstream.onMessage(wire => {
      const input = JSON.parse(String(wire));
      if (input.op?.kind === 'update' && input.op.objectId === shape.id) {
        submitted.push(input);
        if (submitted.length === 1) {
          release = () => upstream.send(wire);
          return;
        }
      }
      upstream.send(wire);
    });
  });
  const position = async () => (await boardState(page, endpoint)).objects.find(object => object.id === shape.id).x;
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await openDiagram(page, scene);
  for (const unavailable of [scene.locked, scene.nestedShape, scene.connector]) {
    await button(outline(page), unavailable.text).press('Enter');
    await expect(moves(page)).toHaveCount(0);
  }
  await button(outline(page), shape.text).press('Enter');
  await expect(moves(page).getByRole('button')).toHaveCount(4);
  await expect.poll(() => selectedColorCenter(page)).toBeGreaterThan(0.35);
  const centerBefore = await selectedColorCenter(page);
  const right = button(moves(page), 'Vers la droite');
  await right.press('Enter');
  await expect(moveStatus(page)).toHaveText('Déplacement en attente de confirmation.');
  await expect(right).toBeFocused();
  await expect(right).toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => submitted).toHaveLength(1);
  expect(await position()).toBe(shape.x);
  expect(await selectedColorCenter(page)).toBeCloseTo(centerBefore, 2);
  expect(await draftsFor(page, board.id)).toBe(0);
  release();
  await expect(moveStatus(page)).toHaveText('Déplacement enregistré.');
  await expect.poll(position).toBe(shape.x + 16);
  await expect.poll(() => selectedColorCenter(page)).toBeGreaterThan(centerBefore + 0.008);
  await expect(right).toBeFocused();
  await button(page, 'Revenir au tableau').click();

  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(position).toBe(shape.x);
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect.poll(position).toBe(shape.x + 16);
  const after = await boardState(page, endpoint);
  expect(after.revision).toBe(before.revision + 3);
  expect(after.objects.find(object => object.id === scene.connector.id))
    .toMatchObject({ fromId: shape.id, toId: scene.nestedShape.id });
  expect(submitted).toHaveLength(3);
  for (const [index, input] of submitted.entries()) {
    const undo = index === 1;
    expect(input).toMatchObject({ type: 'op-diagram-move', op: {
      patch: { x: shape.x + (undo ? 0 : 16), y: shape.y },
      expectedDiagramMove: { frameId: scene.root.id, observedRevision: before.revision, x: shape.x + (undo ? 16 : 0), y: shape.y },
    } });
    expect(input.draftScope).toBe(submitted[0].draftScope);
  }
  expect(new Set(submitted.map(input => input.op.id)).size).toBe(3);
  expect(await draftsFor(page, board.id)).toBe(0);
});

test('a concurrent position change is kept and the diagram shows the refusal', async ({ page, context, baseURL }) => {
  const scene = await freshDiagram(page);
  const { board, endpoint, shape } = scene;
  const before = await boardState(page, endpoint);
  const session = (await context.cookies(baseURL)).find(item => item.name === 'canevif_session');
  expect(Boolean(session)).toBe(true);
  const live = connectBoard(baseURL, board.id, session.name + '=' + session.value);
  try {
    await live.open;
    const initial = await live.next(frame => frame.type === 'snapshot');
    let held;
    await page.routeWebSocket(url => url.pathname === endpoint + '/live', downstream => {
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        if (JSON.parse(String(wire)).type === 'op-diagram-move') held = () => upstream.send(wire);
        else upstream.send(wire);
      });
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openDiagram(page, scene);
    await button(outline(page), shape.text).press('Enter');
    await button(moves(page), 'Vers le bas').click();
    await expect.poll(() => typeof held).toBe('function');
    const remote = { id: randomUUID(), kind: 'update', objectId: shape.id, patch: { x: shape.x + 32 } };
    live.send({ type: 'op', draftScope: initial.draftScope, op: remote });
    expect((await live.next(frame => frame.type === 'op' && frame.op?.id === remote.id)).revision).toBe(before.revision + 1);
    held();
    await expect(moveStatus(page)).toContainText('La zone ou la forme a changé');
    const after = await boardState(page, endpoint);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.objects.find(object => object.id === shape.id)).toMatchObject({ x: shape.x + 32, y: shape.y });
  } finally { await live.close(); }
});

test('reconnect during a presentation replays the same guarded receipt without another move', async ({ page, context, baseURL }) => {
  const scene = await freshDiagram(page);
  const { board, endpoint, shape } = scene;
  const before = await boardState(page, endpoint);
  const peer = await liveEditor(context, baseURL, board.id);
  try {
    const submitted = [];
    let firstSocket, withheld, acknowledged;
    let connections = 0;
    await page.routeWebSocket(url => url.pathname === endpoint + '/live', downstream => {
      const connection = ++connections;
      if (connection === 1) firstSocket = downstream;
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        const data = JSON.parse(String(wire));
        if (data.op?.objectId === shape.id) submitted.push({ connection, data });
        upstream.send(wire);
      });
      upstream.onMessage(wire => {
        const data = JSON.parse(String(wire));
        const originalId = submitted[0]?.data.op.id;
        if (connection === 1 && originalId
          && (data.type === 'op' && data.op.id === originalId
            || data.type === 'ops' && data.operations.some(entry => entry.op.id === originalId))) {
          withheld = true;
          return;
        }
        if (connection === 2 && data.type === 'ack' && data.opId === originalId) acknowledged = data.revision;
        downstream.send(wire);
      });
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openDiagram(page, scene);
    await button(outline(page), shape.text).press('Enter');
    await button(moves(page), 'Vers le haut').press('Enter');
    await expect.poll(() => withheld).toBe(true);
    expect((await boardState(page, endpoint)).revision).toBe(before.revision + 1);
    await startPeerPresentation(peer);
    await expect(viewport(page)).toHaveCount(0);
    await expect(button(page, 'Rejoindre la présentation')).toBeVisible();
    await firstSocket.close({ code: 4001, reason: 'Reconnecter la recette' });
    await expect(viewport(page)).toHaveCount(0);
    await expect.poll(() => acknowledged).toBe(before.revision + 1);
    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    expect(submitted.map(item => item.connection)).toEqual([1, 2]);
    // Le renvoi ajoute seulement ce que son auteur voyait.
    const { seen, ...replayed } = submitted[1].data;
    expect(seen.writes.map(([id]) => id)).toEqual([submitted[0].data.op.id]);
    expect(replayed).toEqual(submitted[0].data);
    expect(submitted[0].data.type).toBe('op-diagram-move');
    const after = await boardState(page, endpoint);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.objects.find(object => object.id === shape.id).y).toBe(shape.y - 16);
    expect(await draftsFor(page, board.id)).toBe(0);
  } finally { await peer.live.close(); }
});

test('a reader and a connection without the capability keep consultation only', async ({ page, browser, baseURL }) => {
  const scene = await freshDiagram(page);
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Camille Consultation');
    await grantByApi(page, scene.board.id, email, 'viewer');
    let capabilityRead = false;
    await page.routeWebSocket(url => url.pathname === scene.endpoint + '/live', downstream => {
      const upstream = downstream.connectToServer();
      upstream.onMessage(wire => {
        const data = JSON.parse(String(wire));
        if (data.type === 'snapshot') {
          capabilityRead = data.diagramMoves === true;
          delete data.diagramMoves;
          downstream.send(JSON.stringify(data));
        } else downstream.send(wire);
      });
    });
    for (const view of [page, reader]) {
      await view.goto('/?board=' + scene.board.id);
      await expect(view.locator('#connection-status')).toContainText('En direct');
      await openDiagram(view, scene);
      await button(outline(view), scene.shape.text).press('Enter');
      await expect(moves(view)).toHaveCount(0);
      await expect(view.getByText('Diagramme en lecture seule', { exact: true })).toBeVisible();
    }
    expect(capabilityRead).toBe(true);
  } finally { await context.close(); }
});

async function liveEditor(context, baseURL, boardId) {
  const session = (await context.cookies(baseURL)).find(item => item.name === 'canevif_session');
  expect(Boolean(session)).toBe(true);
  const live = connectBoard(baseURL, boardId, session.name + '=' + session.value);
  await live.open;
  const snapshot = await live.next(frame => frame.type === 'snapshot');
  return { live, draftScope: snapshot.draftScope };
}

async function changeFromPeer(peer, change) {
  const op = { id: randomUUID(), ...change };
  peer.live.send({ type: 'op', draftScope: peer.draftScope, op });
  await peer.live.next(frame => frame.type === 'op' && frame.op?.id === op.id);
}

async function startPeerPresentation(peer) {
  peer.live.send({ type: 'shared-presentation-start', draftScope: peer.draftScope });
  await peer.live.next(frame => frame.type === 'shared-presentation' && frame.presentation);
}

test('removing the move controls restores focus only when those controls had it', async ({ page, context, baseURL }) => {
  const scene = await freshDiagram(page);
  const { board, shape } = scene;
  const peer = await liveEditor(context, baseURL, board.id);
  try {
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openDiagram(page, scene);
    const row = button(outline(page), shape.text);
    await row.press('Enter');
    const move = button(moves(page), 'Vers la droite');
    await move.focus();
    await expect(move).toBeFocused();
    await changeFromPeer(peer, { kind: 'update', objectId: shape.id, patch: { locked: true } });
    await expect(moves(page)).toHaveCount(0);
    await expect(row).toBeFocused();

    await changeFromPeer(peer, { kind: 'update', objectId: shape.id, patch: { locked: false } });
    await expect(move).toBeVisible();
    const zoom = button(page, 'Agrandir le diagramme');
    await zoom.focus();
    await changeFromPeer(peer, { kind: 'update', objectId: shape.id, patch: { frameParentId: null },
      expectedFrameLayout: { x: shape.x, y: shape.y, parentId: scene.root.id } });
    await expect(row).toHaveCount(0);
    await expect(zoom).toBeFocused();

    await changeFromPeer(peer, { kind: 'update', objectId: scene.locked.id, patch: { locked: false } });
    const removed = button(outline(page), scene.locked.text);
    await removed.press('Enter');
    await move.focus();
    await expect(move).toBeFocused();
    await changeFromPeer(peer, { kind: 'delete', objectId: scene.locked.id });
    await expect(removed).toHaveCount(0);
    await expect(outline(page).getByRole('heading', { name: 'Plan du diagramme', exact: true })).toBeFocused();
  } finally { await peer.live.close(); }
});

test('a move still waiting for its first send is cancelled when a shared presentation begins', async ({ page, context, baseURL }) => {
  const scene = await freshDiagram(page);
  const { board, endpoint, shape } = scene;
  const before = await boardState(page, endpoint);
  const peer = await liveEditor(context, baseURL, board.id);
  try {
    await page.addInitScript(path => {
      const original = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount');
      if (!original?.get || !original.configurable) throw new Error('Un WebSocket natif est requis pour la contrepression.');
      const control = window.diagramTransport = { hold: false, blockedReads: 0 };
      Object.defineProperty(WebSocket.prototype, 'bufferedAmount', {
        configurable: true,
        get() {
          if (control.hold && new URL(this.url).pathname === path) {
            control.blockedReads++;
            return 1024 * 1024;
          }
          return original.get.call(this);
        },
      });
    }, endpoint + '/live');
    // Keep the socket native. Playwright's routeWebSocket shim shadows bufferedAmount on each instance.
    let sent = 0;
    page.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== endpoint + '/live') return;
      socket.on('framesent', ({ payload }) => {
        const input = JSON.parse(String(payload));
        if (input.op?.objectId === shape.id) sent++;
      });
    });
    await page.goto('/?board=' + board.id);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openDiagram(page, scene);
    await button(outline(page), shape.text).press('Enter');
    await page.evaluate(() => { window.diagramTransport.hold = true; });
    await button(moves(page), 'Vers la gauche').press('Enter');
    await expect(moveStatus(page)).toHaveText('Déplacement en attente de confirmation.');
    await expect.poll(() => page.evaluate(() => window.diagramTransport.blockedReads)).toBeGreaterThan(0);
    expect(sent).toBe(0);

    await startPeerPresentation(peer);
    await expect(viewport(page)).toHaveCount(0);
    await expect(button(page, 'Rejoindre la présentation')).toBeVisible();
    await page.evaluate(() => { window.diagramTransport.hold = false; });
    await expect(page.getByText('Le déplacement du diagramme ne peut pas reprendre dans le contexte actuel.', { exact: true }))
      .toBeVisible();
    expect(sent).toBe(0);
    const after = await boardState(page, endpoint);
    expect(after.revision).toBe(before.revision);
    expect(after.objects.find(object => object.id === shape.id)).toMatchObject({ x: shape.x, y: shape.y });
  } finally { await peer.live.close(); }
});
