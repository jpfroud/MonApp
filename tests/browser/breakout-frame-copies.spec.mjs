import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openFacilitation, openWorkshopEntry, registerByApi, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const groups = page => page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });

function watchBoard(page, boardId) {
  const sent = [], commits = [], sessions = [], failures = [];
  const lifecycle = operation => operation.kind === 'create' || operation.kind === 'delete';
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { id, type, operations, op } = JSON.parse(payload.toString());
      if (type.startsWith('op-batch') || type === 'op') {
        const changes = operations ?? [op];
        if (changes.some(lifecycle)) sent.push({ id, type, operations: changes });
      }
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'ops' && message.operations.some(({ op }) => lifecycle(op))) commits.push({ type: 'ops', operations: message.operations });
      if (message.type === 'op' && lifecycle(message.op)) commits.push({ type: 'op', operations: [message] });
      if (message.type === 'breakout-state') sessions.push(message.session);
      if (message.type === 'batch-error') failures.push({ id: message.id, code: message.code });
    });
  });
  return { sent, commits, sessions, failures };
}

function fixtureObjects() {
  const root = { id: randomUUID(), type: 'frame', text: 'Zone modèle', x: 120, y: 125, w: 580, h: 360 };
  const nested = { id: randomUUID(), type: 'frame', text: 'Consigne imbriquée', x: 160, y: 172, w: 290, h: 224, frameParentId: root.id };
  const from = { id: randomUUID(), type: 'sticky', text: 'Hypothèse', x: 196, y: 220, w: 135, h: 90, frameParentId: nested.id };
  const to = { id: randomUUID(), type: 'rect', text: 'Décision', x: 485, y: 222, w: 152, h: 83, frameParentId: root.id };
  const connector = { id: randomUUID(), type: 'connector', text: 'Éclaire', x: 263.5, y: 263.5, w: 297.5, h: 1.5,
    fromId: from.id, toId: to.id, frameParentId: root.id, lineAnchors: 'outline', points: [{ x: 0, y: 1.5 }, { x: 297.5, y: 0 }] };
  const elsewhere = { id: randomUUID(), type: 'sticky', text: 'Hors du modèle', x: 1210, y: 235, w: 160, h: 100 };
  return { root, nested, from, to, connector, elsewhere };
}

test('workshop copies keep the labels of formatted shapes in both new frames', async ({ page }) => {
  await registerByApi(page, 'Nora Atelier enrichi');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Shape-Labels': '1' };
  const fixture = fixtureObjects();
  const format = { version: 1, label: { basis: fixture.to.text, runs: [{ start: 0, end: 8, family: 'serif', bold: true }] } };
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Atelier des libellés',
    scene: { objects: Object.values(fixture), textFormats: [{ objectId: fixture.to.id, format }] },
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const wire = watchBoard(page, board.id);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');

  await openFacilitation(page, 'Groupes d’atelier');
  const host = groups(page);
  await host.getByText('Créer des copies d’une zone', { exact: true }).click();
  await host.getByRole('combobox', { name: 'Zone à copier', exact: true }).selectOption(fixture.root.id);
  await host.getByRole('spinbutton', { name: 'Nombre de copies', exact: true }).fill('2');
  await button(host, 'Créer les copies').click();
  await expect.poll(() => wire.commits.length).toBe(1);
  expect(wire.sent.map(message => message.type)).toEqual(['op-batch-create-rich-text']);
  expect(wire.commits[0].operations).toHaveLength(10);

  const archive = await page.request.get(`/api/boards/${board.id}/native-archive`, { headers: {
    ...headers, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
  } });
  expect(archive.status()).toBe(200);
  const { objects, textFormats } = await archive.json();
  const labels = objects.filter(object => object.type === 'rect' && object.text === fixture.to.text);
  expect(labels).toHaveLength(3);
  expect(textFormats).toHaveLength(3);
  expect(textFormats).toEqual(expect.arrayContaining(labels.map(object => ({ objectId: object.id, format }))));
});

function geometry({ x, y, w, h }) {
  return { x, y, w, h };
}

function inspectCopies(snapshot, original, fixture) {
  const originalIds = new Set(original.objects.map(object => object.id));
  expect(snapshot.objects.filter(object => originalIds.has(object.id))).toEqual(original.objects);
  const appended = snapshot.objects.filter(object => !originalIds.has(object.id));
  const roots = appended.filter(object => object.type === 'frame' && !object.frameParentId);
  expect(appended).toHaveLength(10);
  expect(roots).toHaveLength(2);
  expect(new Set(roots.map(object => object.text)).size).toBe(2);
  expect(new Set(appended.map(object => object.id)).size).toBe(10);
  expect(appended.some(object => object.text === fixture.elsewhere.text)).toBe(false);
  expect(geometry(roots[0])).not.toEqual(geometry(roots[1]));
  for (const root of roots) {
    expect(geometry(root)).not.toEqual(geometry(fixture.root));
    expect(root.w).toBe(fixture.root.w);
    expect(root.h).toBe(fixture.root.h);
    const siblings = appended.filter(object => object.frameParentId === root.id);
    expect(siblings).toHaveLength(3);
    const nested = siblings.find(object => object.text === fixture.nested.text);
    const to = siblings.find(object => object.text === fixture.to.text);
    const connector = siblings.find(object => object.text === fixture.connector.text);
    const descendants = appended.filter(object => object.frameParentId === nested?.id);
    expect(descendants).toHaveLength(1);
    const [from] = descendants;
    expect(from).toMatchObject({ type: 'sticky', text: fixture.from.text });
    expect(connector).toMatchObject({ type: 'connector', fromId: from.id, toId: to.id,
      lineAnchors: fixture.connector.lineAnchors });
    const dx = root.x - fixture.root.x, dy = root.y - fixture.root.y;
    for (const [copy, template] of [[nested, fixture.nested], [from, fixture.from], [to, fixture.to]]) {
      expect(geometry(copy)).toEqual({ x: template.x + dx, y: template.y + dy, w: template.w, h: template.h });
    }
    // La copie garde ses points là où le trait se voit : du bord droit du post-it au bord gauche de la forme.
    const shown = { x: from.x + from.w, y: 263.883 + dy, w: to.x - from.x - from.w, h: .776 };
    for (const [field, value] of Object.entries(shown)) expect(connector[field], field).toBeCloseTo(value, 2);
  }
  return { roots, appended };
}

async function expectBatch(ownerWire, editorWire, index, kind, firstRevision, ids, generations, sentIndex = index) {
  const outgoing = `op-batch-${kind}`;
  await expect.poll(() => editorWire.commits.length).toBe(index + 1);
  await expect.poll(() => ownerWire.sent.length).toBe(sentIndex + 1);
  const sent = ownerWire.sent[sentIndex];
  expect(sent.type).toBe(outgoing);
  expect(sent.operations).toHaveLength(ids.length);
  expect(sent.operations.every(operation => operation.kind === kind)).toBe(true);
  const destination = operation => operation.object?.id ?? operation.objectId;
  expect(new Set(sent.operations.map(destination))).toEqual(new Set(ids));
  if (generations) {
    expect(sent.operations.map(destination)).toEqual([...generations.keys()].reverse());
    for (const { objectId, expectedCreatedRevision } of sent.operations) {
      expect(expectedCreatedRevision).toBe(generations.get(objectId));
    }
  }
  const message = editorWire.commits[index];
  expect(message.type).toBe('ops');
  expect(message.operations.map(operation => operation.revision)).toEqual(ids.map((_, offset) => firstRevision + offset));
  expect(message.operations.every(({ op }) => op.kind === kind)).toBe(true);
  expect(new Set(message.operations.map(({ op }) => destination(op)))).toEqual(new Set(ids));
  return new Map(message.operations.map(({ op, revision }) => [destination(op), revision]));
}

test('owners copy a complete frame in one commit, redo with fresh identities, and use the copies as breakout rooms', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const editorName = 'Camille Édition';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Animation'), registerByApi(editor, editorName)]);
    const fixture = fixtureObjects();
    const imported = await page.request.post('/api/boards/import', { data: {
      name: 'Atelier à dupliquer', objects: Object.values(fixture),
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const ownerWire = watchBoard(page, board.id);
    const editorWire = watchBoard(editor, board.id);
    await grantByApi(page, board.id, email, 'editor');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page, editor].map(async view => {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    const readBoard = async () => {
      const response = await editor.request.get(path);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const waitRevision = async revision => {
      await expect.poll(async () => (await readBoard()).revision).toBe(revision);
      return readBoard();
    };
    const original = await waitRevision(0);

    await openFacilitation(page, 'Groupes d’atelier');
    const host = groups(page);
    await host.getByText('Créer des copies d’une zone', { exact: true }).click();
    await host.getByRole('combobox', { name: 'Zone à copier', exact: true }).selectOption(fixture.root.id);
    const count = host.getByRole('spinbutton', { name: 'Nombre de copies', exact: true });
    const createCopies = button(host, 'Créer les copies');
    await count.fill('101');
    await expect(createCopies).toBeDisabled();
    expect(ownerWire.sent).toEqual([]);
    await count.fill('2');
    await createCopies.click();
    await expect(host.getByRole('status')).toHaveText('2 zones créées et sélectionnées.');
    const copied = inspectCopies(await waitRevision(10), original, fixture);
    const copiedIds = copied.appended.map(object => object.id);
    const copiedGenerations = await expectBatch(ownerWire, editorWire, 0, 'create', 1, copiedIds);
    const start = button(host, 'Démarrer les groupes');
    for (const root of copied.roots) await expect(host.getByRole('checkbox', { name: root.text, exact: true })).toBeChecked();
    await expect(host.getByRole('checkbox', { name: fixture.root.text, exact: true })).not.toBeChecked();
    await expect(start).toBeEnabled();
    await button(host, 'Fermer').click();

    const undo = button(page, 'Annuler (Ctrl+Z)');
    const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
    await undo.click();
    expect((await waitRevision(20)).objects).toEqual(original.objects);
    await expectBatch(ownerWire, editorWire, 1, 'delete', 11, copiedIds, copiedGenerations);
    await redo.click();
    const redone = inspectCopies(await waitRevision(30), original, fixture);
    const redoneIds = redone.appended.map(object => object.id);
    expect(redoneIds.every(id => !copiedGenerations.has(id))).toBe(true);
    expect(redone.roots.map(root => ({ text: root.text, ...geometry(root) })))
      .toEqual(copied.roots.map(root => ({ text: root.text, ...geometry(root) })));
    const redoneGenerations = await expectBatch(ownerWire, editorWire, 2, 'create', 21, redoneIds);

    await openFacilitation(page, 'Groupes d’atelier');
    for (const root of redone.roots) await host.getByRole('checkbox', { name: root.text, exact: true }).check();
    const firstRoom = redone.roots[0];
    await host.getByRole('combobox', { name: `Groupe de ${editorName}`, exact: true }).selectOption(firstRoom.id);
    await start.click();
    const stop = button(host, 'Terminer les groupes');
    await expect(stop).toBeVisible();
    await expect.poll(() => editorWire.sessions.at(-1)?.frameId).toBe(firstRoom.id);
    expect(new Set(editorWire.sessions.at(-1).rooms.map(room => room.frameId))).toEqual(new Set(redone.roots.map(root => root.id)));
    await openWorkshopEntry(editor, 'Groupes d’atelier');
    await expect(groups(editor).getByRole('status')).toHaveText(`Vous êtes dans « ${firstRoom.text} ».`);
    await expect(groups(editor).getByText('Créer des copies d’une zone', { exact: true })).toHaveCount(0);
    await expect(button(groups(editor), 'Créer les copies')).toHaveCount(0);
    await stop.click();
    await expect.poll(() => editorWire.sessions.at(-1)).toBeNull();
    await button(host, 'Fermer').click();
    await button(groups(editor), 'Fermer').click();

    await editor.goto(`/?board=${board.id}#object=${firstRoom.id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await showObjectProperties(editor);
    const lock = editor.getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true });
    await lock.click();
    const locked = await waitRevision(31);
    expect(locked.objects.find(object => object.id === firstRoom.id).locked).toBe(true);
    await expect(lock).toBeChecked();
    await undo.click();
    await expect.poll(() => ownerWire.failures.at(-1)?.code).toBe('object_locked');
    expect(ownerWire.sent).toHaveLength(4);
    const rejected = ownerWire.sent[3];
    expect(rejected.type).toBe('op-batch-delete');
    expect(rejected.id).toBe(ownerWire.failures.at(-1).id);
    expect(editorWire.commits).toHaveLength(3);
    expect(await readBoard()).toMatchObject({ revision: 31, objects: locked.objects });

    await lock.click();
    await waitRevision(32);
    await expect(lock).not.toBeChecked();
    await undo.click();
    expect((await waitRevision(42)).objects).toEqual(original.objects);
    await expectBatch(ownerWire, editorWire, 3, 'delete', 33, redoneIds, redoneGenerations, 4);
    expect(ownerWire.sent[4].id).not.toBe(rejected.id);
  } finally {
    await context.close();
  }
});

async function storedCopyDrafts(page, boardId, marker) {
  return page.evaluate(async ({ boardId, marker }) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('canevif-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction('operations').objectStore('operations').getAll();
        request.onsuccess = () => resolve(request.result.filter(record => record.boardId === boardId).map(record => ({
          encrypted: record.ciphertext instanceof ArrayBuffer && record.ciphertext.byteLength > 16 && record.iv.length === 12,
          clearMarker: JSON.stringify(record).includes(marker),
        })));
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  }, { boardId, marker });
}

test('a committed frame-copy batch with a lost WebSocket receipt replays once from the encrypted outbox', async ({ page }) => {
  test.setTimeout(150_000);
  await registerByApi(page, 'Nora Reconnexion');
  const fixture = fixtureObjects();
  const marker = `Consigne-${randomUUID()}`;
  fixture.from.text = marker;
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Copies en attente de confirmation', objects: Object.values(fixture),
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const snapshot = async () => {
    const response = await page.request.get(path);
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const draft = () => storedCopyDrafts(page, board.id, marker);
  const routed = [], interceptedCommits = [], acknowledgments = [];
  let sockets = 0;
  await page.routeWebSocket(url => url.pathname === path + '/live', route => {
    const socket = ++sockets;
    const server = route.connectToServer();
    route.onMessage(message => {
      const raw = message.toString();
      if (JSON.parse(raw).type === 'op-batch-create') routed.push({ socket, raw });
      server.send(message);
    });
    server.onMessage(message => {
      const data = JSON.parse(message.toString());
      if (socket === 1 && ['ops', 'op', 'ack'].includes(data.type)) {
        if (data.type === 'ops') interceptedCommits.push(data.operations);
        return;
      }
      if (socket > 1 && data.type === 'ack') acknowledgments.push({ opId: data.opId, revision: data.revision });
      route.send(message);
    });
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${board.id}`);
  const status = page.locator('#connection-status');
  await expect(status).toContainText('En direct');
  const original = await snapshot();
  expect(original.revision).toBe(0);
  await openFacilitation(page, 'Groupes d’atelier');
  const host = groups(page);
  await host.getByText('Créer des copies d’une zone', { exact: true }).click();
  await host.getByRole('combobox', { name: 'Zone à copier', exact: true }).selectOption(fixture.root.id);
  await host.getByRole('spinbutton', { name: 'Nombre de copies', exact: true }).fill('2');
  await button(host, 'Créer les copies').click();
  await expect(status).toContainText('Synchronisation');
  await expect.poll(() => routed.length).toBe(1);
  expect(routed[0].socket).toBe(1);
  await expect.poll(draft).toEqual([{ encrypted: true, clearMarker: false }]);
  await expect.poll(() => interceptedCommits.length).toBe(1);
  const applied = interceptedCommits[0];
  expect(applied.map(({ revision }) => revision)).toEqual(Array.from({ length: 10 }, (_, index) => index + 1));
  const committed = await snapshot();
  expect(committed.revision).toBe(10);
  const { appended } = inspectCopies(committed, original, fixture);
  expect(new Set(applied.map(({ op }) => op.object.id))).toEqual(new Set(appended.map(object => object.id)));

  await page.reload();
  await expect(status).toContainText('En direct');
  await expect.poll(draft).toEqual([]);
  expect(routed.map(({ socket }) => socket)).toEqual([1, 2]);
  expect(routed[1].raw === routed[0].raw).toBe(true);
  expect(acknowledgments).toEqual(applied.map(({ op, revision }) => ({ opId: op.id, revision })));
  expect(await snapshot()).toMatchObject({ revision: 10, objects: committed.objects });
});
