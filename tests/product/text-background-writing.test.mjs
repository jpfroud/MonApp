import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const color = '#bde9e1';
const alternative = '#ddc5ff';

async function status(promise, expected) {
  const response = await promise;
  assert.equal(response.status, expected, response.data?.message ?? response.data?.code);
  return response.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false, authRateLimit: false });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer] = await Promise.all(['Autrice du titre', 'Membre éditeur', 'Membre lecteur']
    .map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, {
    cookie: actor.cookie, headers: { 'X-Canevif-Account': actor.id }, method, body,
  });
  const paragraph = { id: randomUUID(), type: 'text', x: -40, y: 30, w: 240, h: 90, text: 'Atelier interne', fill: '#f5e1bb' };
  const locked = { ...paragraph, id: randomUUID(), x: 220, text: 'Intitulé verrouillé', locked: true };
  const sticky = { ...paragraph, id: randomUUID(), x: 480, type: 'sticky', text: 'Note ordinaire' };
  const { board } = await status(call(owner, '/api/boards/import', 'POST', {
    name: 'Arrière-plan des textes', objects: [paragraph, locked, sticky],
  }), 201);
  const path = '/api/boards/' + board.id;
  await Promise.all([[editor, 'editor'], [viewer, 'viewer']].map(([actor, role]) =>
    status(call(owner, path + '/share', 'POST', { email: actor.email, role }), 200)));

  async function connect(actor, negotiated = true) {
    const query = [['account', actor.id], ...(negotiated ? [['textBackgrounds', '1']] : [])];
    const client = connectBoard(app.url, board.id, actor.cookie, query);
    sockets.push(client);
    await client.open;
    const snapshot = await client.next(message => message.type === 'snapshot');
    return { client, snapshot };
  }
  async function scene() {
    const { revision, objects } = await status(call(owner, path), 200);
    return { revision, objects };
  }
  const workshop = data => status(call(owner, path + '/private-workshop', 'POST', data), 200);
  return { owner, editor, viewer, paragraph, locked, sticky, connect, scene, workshop };
}

function backgroundCommand(draftScope, objectId, observedRevision, expectedColor, color) {
  return {
    type: 'op-text-background', draftScope,
    op: { id: randomUUID(), kind: 'update', objectId, patch: {}, expectedTextBackground: { observedRevision, expectedColor, color } },
  };
}

function resultFor(client, id) {
  return client.next(message => message.op?.id === id || message.opId === id);
}

function write(client, command) {
  const response = resultFor(client, command.op.id);
  client.send(command);
  return response;
}

function checkCommit(received, command, revision) {
  assert.equal(received.type, 'op');
  assert.equal(received.revision, revision);
  assert.deepEqual(received.op, { id: command.op.id, kind: 'update', objectId: command.op.objectId, patch: {} });
}

test('a negotiated background is written once, projected to capable readers, and cleared without patching the object', async t => {
  const f = await fixture(t);
  const [owner, viewer, legacy] = await Promise.all([f.connect(f.owner), f.connect(f.viewer), f.connect(f.owner, false)]);
  const before = await f.scene();
  assert.equal(owner.snapshot.textBackgroundEdits, true);
  assert.deepEqual(owner.snapshot.textBackgrounds, []);
  assert.equal(legacy.snapshot.textBackgroundEdits, undefined);
  assert.equal(legacy.snapshot.textBackgrounds, undefined);

  const set = backgroundCommand(owner.snapshot.draftScope, f.paragraph.id, before.revision, null, color);
  const [authored, received, compatible] = await Promise.all([
    write(owner.client, set), resultFor(viewer.client, set.op.id), resultFor(legacy.client, set.op.id),
  ]);
  for (const event of [authored, received, compatible]) checkCommit(event, set, before.revision + 1);
  assert.equal(authored.textBackground, color);
  assert.equal(received.textBackground, color);
  assert.equal(Object.hasOwn(compatible, 'textBackground'), false);
  assert.deepEqual(await f.scene(), { ...before, revision: before.revision + 1 });

  const joined = await f.connect(f.viewer);
  assert.deepEqual(joined.snapshot.textBackgrounds, [{ objectId: f.paragraph.id, color }]);
  assert.deepEqual(joined.snapshot.objects, before.objects);

  const stale = backgroundCommand(owner.snapshot.draftScope, f.paragraph.id, authored.revision, null, alternative);
  assert.equal((await write(owner.client, stale)).code, 'text_background_changed');
  assert.deepEqual(await f.scene(), { ...before, revision: authored.revision });

  const clear = backgroundCommand(owner.snapshot.draftScope, f.paragraph.id, authored.revision, color, null);
  const [cleared, clearedForViewer] = await Promise.all([write(owner.client, clear), resultFor(viewer.client, clear.op.id)]);
  checkCommit(cleared, clear, authored.revision + 1);
  assert.equal(cleared.textBackground, null);
  assert.equal(clearedForViewer.textBackground, null);
  const replay = owner.client.next(message => message.type === 'ack' && message.opId === set.op.id);
  owner.client.send(set);
  const acknowledged = await replay;
  assert.equal(acknowledged.revision, authored.revision);
  assert.equal(acknowledged.textBackgroundTargetCurrent, true);
  assert.deepEqual(await f.scene(), { ...before, revision: cleared.revision });
  assert.deepEqual((await f.connect(f.viewer)).snapshot.textBackgrounds, []);
});

test('background writes check scope, eligible origin, capabilities, concurrency and incarnation', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer, legacy] = await Promise.all([
    f.connect(f.owner), f.connect(f.editor), f.connect(f.viewer), f.connect(f.owner, false),
  ]);
  const before = await f.scene();
  const scope = owner.snapshot.draftScope;

  const badScope = backgroundCommand(randomUUID(), f.paragraph.id, before.revision, null, color);
  assert.equal((await write(owner.client, badScope)).code, 'write_scope_changed');
  const viewerCommand = backgroundCommand(scope, f.paragraph.id, before.revision, null, color);
  assert.equal((await write(viewer.client, viewerCommand)).code, 'forbidden');
  const historical = backgroundCommand(legacy.snapshot.draftScope, f.paragraph.id, before.revision, null, color);
  assert.equal((await write(legacy.client, historical)).code, 'invalid_request');
  const malformed = backgroundCommand(scope, f.paragraph.id, before.revision, null, '#bde9e1aa');
  assert.equal((await write(owner.client, malformed)).code, 'invalid_request');
  for (const [target, code] of [[f.sticky, 'invalid_request'], [f.locked, 'object_locked']]) {
    const wrongTarget = backgroundCommand(scope, target.id, before.revision, null, color);
    assert.equal((await write(owner.client, wrongTarget)).code, code);
  }
  const raw = { type: 'op', draftScope: scope, op: {
    id: randomUUID(), kind: 'update', objectId: f.paragraph.id, patch: { textBackground: color },
  } };
  assert.equal((await write(owner.client, raw)).code, 'invalid_request');
  assert.deepEqual(await f.scene(), before);

  const first = backgroundCommand(scope, f.paragraph.id, before.revision, null, color);
  const second = backgroundCommand(editor.snapshot.draftScope, f.paragraph.id, before.revision, null, alternative);
  // A socket can also receive the other actor's commit. Each predicate pins its own request.
  const concurrent = await Promise.all([write(owner.client, first), write(editor.client, second)]);
  assert.deepEqual(concurrent.map(event => event.type).sort(), ['error', 'op']);
  assert.equal(concurrent.find(event => event.type === 'error').code, 'text_background_changed');
  const applied = concurrent.find(event => event.type === 'op');
  assert.equal(applied.revision, before.revision + 1);
  assert.deepEqual(await f.scene(), { ...before, revision: applied.revision });

  const workshop = await f.workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  await owner.client.next(message => message.type === 'private-workshop-changed' && message.active);
  const privateWrite = backgroundCommand(scope, f.paragraph.id, applied.revision, applied.textBackground, null);
  assert.equal((await write(owner.client, privateWrite)).code, 'text_background_unavailable');
  await f.workshop({ action: 'close', roundId: workshop.round.id });
  await owner.client.next(message => message.type === 'private-workshop-changed' && message.active === false);

  const replaced = backgroundCommand(scope, f.paragraph.id, applied.revision, null, alternative);
  const removed = await write(owner.client, { type: 'op', draftScope: scope,
    op: { id: randomUUID(), kind: 'delete', objectId: f.paragraph.id } });
  assert.equal(removed.type, 'op');
  const recreated = await write(owner.client, { type: 'op', draftScope: scope,
    op: { id: randomUUID(), kind: 'create', object: f.paragraph } });
  assert.equal(recreated.type, 'op');
  assert.equal((await write(owner.client, replaced)).code, 'object_replaced');
  const [original, author] = applied.op.id === first.op.id ? [first, owner.client] : [second, editor.client];
  const replay = author.next(message => message.type === 'ack' && message.opId === original.op.id);
  author.send(original);
  const acknowledged = await replay;
  assert.equal(acknowledged.revision, applied.revision);
  assert.equal(acknowledged.textBackgroundTargetCurrent, false);
  const newSnapshot = (await f.connect(f.viewer)).snapshot;
  assert.equal(newSnapshot.revision, recreated.revision);
  // Le même texte remis retrouve son fond, avec une nouvelle création que les commandes d’avant ne visent plus.
  assert.deepEqual(newSnapshot.textBackgrounds, [{ objectId: f.paragraph.id, color: applied.textBackground }]);
});
