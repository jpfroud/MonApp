import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';
import { boardStylePatch, copyBoardObjectStyle } from '../../src/board-style-clipboard.ts';
import { applyOperation } from '../../src/model.ts';
import { atomicUpdateOperations } from '../../server/validation.mjs';
import { createStore } from '../../server/store.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';

const objects = [
  { id: 'text', type: 'text', x: -150, y: 60, w: 110, h: 70, text: 'Texte à conserver', rotation: 8,
    linkUrl: 'https://example.test/texte', fontWeight: 'normal', textColor: '#243046' },
  { id: 'shape', type: 'rect', shape: 'diamond', x: 120, y: -40, w: 180, h: 110, text: 'Forme cible', layer: 2,
    fill: '#e0823e', stroke: '#674526', fontSize: 22 },
  { id: 'locked', type: 'ellipse', x: 650, y: 80, w: 125, h: 98, text: 'Forme protégée', locked: true, opacity: 0.6 },
  { id: 'note', type: 'sticky', x: 20, y: 240, w: 150, h: 105, text: 'Note préservée', fill: '#ffe39b' },
  { id: 'attached', type: 'connector', x: -95, y: 56, w: 306, h: 39, fromId: 'text', toId: 'shape' },
];
const typography = { textColor: '#491477', fontWeight: 'bold', fontStyle: 'italic', textAlign: 'right', fontSize: 34, opacity: 0.35 };
const format = { ...typography, fill: '#f4c0ec', stroke: '#5e3a72', strokeWidth: 0 };
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const batch = (scope, ...operations) => ({ type: 'op-batch', id: randomUUID(), draftScope: scope, operations });

async function fixture(t, { classified = false, seeded = objects } = {}) {
  const database = await temporaryDatabase();
  const sockets = [], replicas = [];
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await Promise.all([app?.close(), ...replicas.splice(0).map(replica => replica.close())]); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, viewer] = await Promise.all(['Lou Propriétaire', 'Sacha Édition', 'Mina Lecture'].map(name => account(app.url, name)));
  async function call(actor, path, method, body, status) {
    const response = await request(app.url, path, { cookie: actor.cookie, headers: { 'X-MonApp-Account': actor.id }, method, body });
    assert.equal(response.status, status, response.data?.code);
    return response.data;
  }
  let publishPolicy;
  let board;
  if (classified) {
    const { organization } = await call(owner, '/api/organizations', 'POST', { name: 'Recette styles classifiés' }, 201);
    const organizationPath = `/api/organizations/${organization.id}`;
    const { space } = await call(owner, `${organizationPath}/spaces`, 'POST', { name: 'Atelier styles' }, 201);
    for (const [actor, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
      const { token } = await call(owner, `${organizationPath}/invites`, 'POST', undefined, 201);
      await call(actor, '/api/organization-invites/redeem', 'POST', { token }, 200);
      await call(owner, `/api/spaces/${space.id}/members/${actor.id}`, 'PUT', { role }, 200);
    }
    const policy = `${organizationPath}/classification`;
    publishPolicy = async restrictReplication => {
      const { state: current } = await call(owner, policy, 'GET', undefined, 200);
      const label = { id: 'team', name: 'Usage équipe', description: '', color: 'teal', guidelineUrl: null,
        ...(restrictReplication && { restrictReplication }) };
      const { state: draft } = await call(owner, policy, 'PUT', { expectedVersion: current.version,
        catalog: { labels: [label], defaultId: label.id } }, 200);
      await call(owner, `${policy}/publish`, 'POST', { expectedVersion: draft.version }, 200);
    };
    await publishPolicy(false);
    ({ board } = await call(owner, '/api/boards', 'POST', { name: 'Styles natifs', spaceId: space.id }, 201));
  } else {
    ({ board } = await call(owner, '/api/boards/import', 'POST', { name: 'Styles natifs', objects: seeded }, 201));
  }
  const path = `/api/boards/${board.id}`;
  if (classified) {
    const initial = await open(owner);
    for (const object of seeded) {
      const op = { id: randomUUID(), kind: 'create', object };
      initial.live.send({ type: 'op', op, draftScope: initial.scope });
      const sent = await initial.live.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(sent.type, 'op', sent.code);
    }
  } else {
    for (const [actor, role] of [[editor, 'editor'], [viewer, 'viewer']]) await call(owner, `${path}/share`, 'POST', { email: actor.email, role }, 200);
  }
  return { owner, editor, viewer, open, publishPolicy, path, call,
    async snapshot(server = app) {
      const response = await request(server.url, path, { cookie: viewer.cookie });
      assert.equal(response.status, 200);
      const { revision, objects } = response.data;
      return { revision, objects };
    },
    async openReplica(factory = startServer) {
      const replica = await factory(database.path, { staticDir: null, secureCookies: false, rollingAsset: async () => undefined });
      replicas.push(replica);
      return replica;
    },
    async restart() { await stop(); app = await start(); },
  };

  async function open(actor, query, server = app) {
    const live = connectBoard(server.url, board.id, actor.cookie, query ? [['account', actor.id], ...query] : []);
    sockets.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'op' || message.type === 'ops') packets.push(message);
    });
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, scope: snapshot.draftScope, revision: snapshot.revision, snapshot, async drain() {
      const marker = Buffer.from(randomUUID());
      const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
      live.socket.ping(marker);
      assert.deepEqual((await pong)[0], marker);
      return packets.splice(0);
    } };
  }
}

async function reject(client, envelope, code) {
  client.live.send(envelope);
  const error = await client.live.next(message => message.type === 'batch-error' && message.id === envelope.id);
  assert.equal(error.code, code);
}

test('style-only text and shape updates commit as one durable batch, and replay does not broadcast', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const [writer, reader] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  const before = await f.snapshot();
  const styled = batch(writer.scope, update('text', typography), update('shape', format));
  await reject(reader, { ...styled, draftScope: undefined }, 'forbidden');
  await reject(writer, { ...styled, id: randomUUID(), draftScope: randomUUID() }, 'write_scope_changed');
  assert.deepEqual(await f.snapshot(), before);
  assert.deepEqual(await reader.drain(), []);

  writer.live.send(styled);
  await writer.live.next(message => message.type === 'op' && message.op.id === styled.operations.at(-1).id);
  assert.deepEqual(await reader.drain(), [{ type: 'ops', operations: styled.operations.map((op, index) => ({
    op, revision: before.revision + index + 1, userId: f.editor.id,
  })) }]);
  const expected = { revision: before.revision + 2,
    objects: before.objects.map(object => ({ ...object, ...(object.id === 'text' ? typography : object.id === 'shape' ? format : {}) })) };
  assert.deepEqual(await f.snapshot(), expected);

  await f.restart();
  const [renewed, observer] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  assert.equal(renewed.scope, writer.scope);
  assert.equal(observer.revision, expected.revision);
  renewed.live.send(styled);
  for (const [index, { id }] of styled.operations.entries()) {
    assert.deepEqual(await renewed.live.next(message => message.type === 'ack' && message.opId === id),
      { type: 'ack', opId: id, revision: before.revision + index + 1 });
  }
  assert.deepEqual(await observer.drain(), []);
  assert.deepEqual(await f.snapshot(), expected);
});

test('incorrect style batches roll back, and a locked target leaves a durable terminal rejection', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const [writer, owner, reader] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.viewer)]);
  const before = await f.snapshot();
  for (const operations of [
    [update('shape', { fill: '#581e42', x: 2 })],
    [update('shape', format), update('locked', { x: 40 })],
    [update('shape', { x: 40 }), update('locked', format)],
    [update('shape', { fontSize: 28 }), update('shape', { opacity: 0.7 })],
    [update('shape', format), update('note', typography)],
    [update('shape', format), update('text', { fill: '#f0d7be' })],
  ]) {
    await reject(writer, batch(writer.scope, ...operations), 'invalid_request');
    assert.deepEqual(await f.snapshot(), before);
    assert.deepEqual(await reader.drain(), []);
  }

  const lockedBatch = batch(writer.scope, update('shape', format), update('locked', format));
  await reject(writer, lockedBatch, 'object_locked');
  assert.deepEqual(await f.snapshot(), before);
  assert.deepEqual(await reader.drain(), []);
  const unlock = update('locked', { locked: false });
  owner.live.send({ type: 'op', op: unlock, draftScope: owner.scope });
  await owner.live.next(message => message.type === 'op' && message.op.id === unlock.id);
  assert.equal((await reader.drain()).length, 1);
  const unlocked = await f.snapshot();
  assert.equal(unlocked.revision, before.revision + 1);

  await f.restart();
  const [renewed, observer] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  await reject(renewed, lockedBatch, 'object_locked');
  renewed.live.send({ type: 'op', op: lockedBatch.operations[0], draftScope: renewed.scope });
  assert.equal((await renewed.live.next(message => message.type === 'error' && message.opId === lockedBatch.operations[0].id)).code, 'object_locked');
  assert.deepEqual(await observer.drain(), []);
  assert.deepEqual(await f.snapshot(), unlocked);

  const retry = batch(renewed.scope, ...lockedBatch.operations.map(({ objectId, patch }) => update(objectId, patch)));
  renewed.live.send(retry);
  await renewed.live.next(message => message.type === 'op' && message.op.id === retry.operations.at(-1).id);
  const [commit] = await observer.drain();
  assert.equal(commit.type, 'ops');
  assert.deepEqual(commit.operations.map(entry => entry.revision), [unlocked.revision + 1, unlocked.revision + 2]);
  assert.deepEqual(await f.snapshot(), { revision: unlocked.revision + 2,
    objects: unlocked.objects.map(object => ({ ...object, ...(['shape', 'locked'].includes(object.id) ? format : {}) })) });
});

test('replication policy blocks fresh style batches and preserves ordinary field edits and durable receipts', { timeout: 18_000 }, async t => {
  const f = await fixture(t, { classified: true });
  const [writer, reader] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  const before = await f.snapshot();
  const allowedBatch = batch(writer.scope, update('text', typography), update('shape', format));
  writer.live.send(allowedBatch);
  await writer.live.next(message => message.type === 'op' && message.op.id === allowedBatch.operations.at(-1).id);
  assert.deepEqual(await reader.drain(), [{ type: 'ops', operations: allowedBatch.operations.map((op, index) => ({
    op, revision: before.revision + index + 1, userId: f.editor.id,
  })) }]);
  const applied = await f.snapshot();
  assert.equal(applied.revision, before.revision + 2);

  await f.publishPolicy(true);
  const denied = batch(writer.scope, update('text', { opacity: 0.62 }), update('shape', { fill: '#11bbcc' }));
  await reject(writer, denied, 'board_replication_restricted');
  writer.live.send(allowedBatch);
  for (const [index, { id }] of allowedBatch.operations.entries()) {
    assert.deepEqual(await writer.live.next(message => message.type === 'ack' && message.opId === id),
      { type: 'ack', opId: id, revision: before.revision + index + 1 });
  }
  assert.deepEqual(await f.snapshot(), applied);
  assert.deepEqual(await reader.drain(), []);

  const independent = update('shape', { stroke: '#112233' });
  writer.live.send({ type: 'op', op: independent, draftScope: writer.scope });
  const ordinary = await writer.live.next(message => message.op?.id === independent.id || message.opId === independent.id);
  assert.equal(ordinary.type, 'op', ordinary.code);
  assert.equal(ordinary.revision, applied.revision + 1);
  assert.deepEqual(await reader.drain(), [ordinary]);
  const manual = await f.snapshot();
  assert.equal(manual.objects.find(object => object.id === 'shape').stroke, '#112233');

  await f.publishPolicy(false);
  await f.restart();
  const [reopened, observer] = await Promise.all([f.open(f.editor), f.open(f.viewer)]);
  assert.equal(reopened.scope, writer.scope);
  await reject(reopened, denied, 'board_replication_restricted');
  const retry = batch(reopened.scope, ...denied.operations.map(({ objectId, patch }) => update(objectId, patch)));
  reopened.live.send(retry);
  await reopened.live.next(message => message.type === 'op' && message.op.id === retry.operations.at(-1).id);
  assert.deepEqual(await observer.drain(), [{ type: 'ops', operations: retry.operations.map((op, index) => ({
    op, revision: manual.revision + index + 1, userId: f.editor.id,
  })) }]);
  assert.deepEqual(await f.snapshot(), { revision: manual.revision + 2, objects: manual.objects.map(object => ({ ...object,
    ...retry.operations.find(op => op.objectId === object.id)?.patch })) });
});

const connectionCapability = ['connectionStyleBatches', '1'];
const connectionObjects = [...objects,
  { id: 'style-sample', type: 'arrow', x: -350, y: -230, w: 240, h: 35, text: 'Style', color: '#314159', strokeWidth: 5,
    fontSize: 24, fontWeight: 'bold', fontStyle: 'italic', textColor: '#225588', opacity: .48,
    lineRoute: 'curve', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none' },
  { id: 'free-line', type: 'line', x: -260, y: 170, w: 210, h: 45, text: 'Trait à conserver', color: '#abc',
    linkUrl: 'https://example.test/ligne', strokeWidth: 0, lineEndArrow: 'arrow' },
  { id: 'protected-line', type: 'line', x: 95, y: 190, w: 190, h: 15, text: 'Verrou', locked: true },
  { id: 'parallel', type: 'connector', x: -95, y: 56, w: 306, h: 39, fromId: 'text', toId: 'shape', lineAnchors: 'outline',
    text: 'Parallèle', stroke: '#e4a032', lineEndArrow: 'arrow', linePattern: 'solid' },
  { id: 'loop', type: 'connector', x: 0, y: 0, w: 0, h: 0, fromId: 'shape', toId: 'shape', text: 'Boucle', lineAnchors: 'outline' },
];

function connectionCommand(scope, scene, choices) {
  return { type: 'op-batch-connection-style', id: randomUUID(), draftScope: scope, operations: choices.map(([object, patch]) => ({
    ...update(object.id, patch), expectedConnectionStyle: { observedRevision: scene.revision, type: object.type,
      fields: Object.fromEntries(Object.keys(patch).map(field => [field, object[field] ?? null])),
      ...(Object.hasOwn(patch, 'stroke') && { legacyColor: object.color ?? null }) },
  })) };
}

const target = (scene, id) => scene.objects.find(object => object.id === id);
const styleChoices = (scene, ids) => ids.map(id => {
  const object = target(scene, id);
  return [object, boardStylePatch(copyBoardObjectStyle(target(scene, 'style-sample')), object)];
});

async function commitConnection(client, command, revision) {
  client.live.send(command);
  for (const [index, { id, kind, objectId, patch }] of command.operations.entries()) {
    const event = await client.live.next(message => message.op?.id === id || message.type === 'batch-error' && message.id === command.id);
    assert.equal(event.type, 'op', `${event.code ?? ''} ${event.message ?? ''}`);
    assert.deepEqual(event.op, { id, kind, objectId, patch });
    assert.equal(event.revision, revision + index + 1);
  }
}

async function singleConnection(client, operation) {
  client.live.send({ type: 'op', draftScope: client.scope, op: operation });
  const event = await client.live.next(message => message.op?.id === operation.id || message.opId === operation.id);
  assert.equal(event.type, 'op', event.code);
  return event;
}

test('connection style is a private guarded batch, with exact reset deltas or refreshed prior readers', { timeout: 20_000 }, async t => {
  const f = await fixture(t, { seeded: connectionObjects });
  const [writer, modern, prior, incapable] = await Promise.all([
    f.open(f.editor, [connectionCapability]), f.open(f.viewer, [connectionCapability]), f.open(f.viewer, []), f.open(f.editor, []),
  ]);
  assert.equal(writer.snapshot.connectionStyleBatches, true);
  assert.equal(prior.snapshot.connectionStyleBatches, undefined);
  assert.equal((await f.open(f.editor, [connectionCapability, connectionCapability])).snapshot.connectionStyleBatches, undefined);
  const before = await f.snapshot();
  const command = connectionCommand(writer.scope, before, styleChoices(before, ['free-line', 'attached', 'parallel', 'loop']));
  await reject(incapable, command, 'invalid_request');
  await reject(writer, { ...command, id: randomUUID(), type: 'op-batch' }, 'invalid_request');
  await reject(modern, command, 'write_scope_changed');
  await commitConnection(writer, command, before.revision);
  const expected = { revision: before.revision + command.operations.length,
    objects: command.operations.reduce(applyOperation, before.objects) };
  assert.deepEqual(await f.snapshot(), expected);
  const publicOps = command.operations.map(({ expectedConnectionStyle, ...op }, index) => ({ op, userId: f.editor.id, revision: before.revision + index + 1 }));
  assert.deepEqual(await modern.drain(), [{ type: 'ops', operations: publicOps }]);
  assert.deepEqual(await prior.drain(), [{ type: 'ops', operations: publicOps }]);
  const undo = connectionCommand(writer.scope, expected, command.operations.map(op => [target(expected, op.objectId), op.expectedConnectionStyle.fields]));
  await commitConnection(writer, undo, expected.revision);
  const restored = { revision: expected.revision + command.operations.length, objects: before.objects };
  assert.deepEqual(await f.snapshot(), restored);
  const refreshed = await prior.live.next(message => message.type === 'snapshot' && message.revision === restored.revision);
  assert.deepEqual(refreshed.objects, before.objects);
  assert.deepEqual(await prior.drain(), []);
  const modernUndo = await modern.drain();
  assert.deepEqual(modernUndo[0].operations.reduce((scene, entry) => applyOperation(scene, entry.op), expected.objects), before.objects);
  await f.restart();
  const reopened = await f.open(f.editor, [connectionCapability]);
  reopened.live.send(command);
  for (const [index, operation] of command.operations.entries()) {
    const ack = await reopened.live.next(message => message.type === 'ack' && message.opId === operation.id);
    assert.equal(ack.revision, before.revision + index + 1);
  }
  assert.deepEqual(await f.snapshot(), restored);
  const redo = connectionCommand(reopened.scope, restored, command.operations.map(op => [target(restored, op.objectId), op.patch]));
  await commitConnection(reopened, redo, restored.revision);
  assert.deepEqual((await f.snapshot()).objects, expected.objects);
});

test('connection style CAS preserves independent changes and rejects incompatible, locked and reborn targets atomically', async t => {
  const f = await fixture(t, { seeded: connectionObjects });
  const writer = await f.open(f.editor, [connectionCapability]);
  const peer = await f.open(f.owner, []);
  const before = await f.snapshot();
  const command = () => connectionCommand(writer.scope, before, styleChoices(before, ['free-line', 'attached']));
  const malformed = command();
  malformed.operations[1].patch.text = 'Injecté';
  malformed.operations[1].expectedConnectionStyle.fields.text = 'Ancien';
  await reject(writer, malformed, 'invalid_request');
  await reject(writer, connectionCommand(writer.scope, before, [[target(before, 'shape'), { stroke: '#123456' }]]), 'invalid_request');
  const mixed = command();
  delete mixed.operations[1].expectedConnectionStyle;
  await reject(writer, mixed, 'invalid_request');
  const individual = command().operations[0];
  writer.live.send({ type: 'op', draftScope: writer.scope, op: individual });
  assert.equal((await writer.live.next(message => message.opId === individual.id)).code, 'invalid_request');
  const locked = connectionCommand(writer.scope, before, styleChoices(before, ['free-line', 'protected-line']));
  await reject(writer, locked, 'object_locked');
  assert.deepEqual(await f.snapshot(), before);
  const stale = command();
  await singleConnection(peer, update('free-line', { color: '#765432' }));
  const recolored = await f.snapshot();
  await reject(writer, stale, 'connection_style_changed');
  assert.deepEqual(await f.snapshot(), recolored);
  const independent = connectionCommand(writer.scope, recolored, styleChoices(recolored, ['free-line', 'attached']));
  await singleConnection(peer, update('free-line', { text: 'Texte concurrent conservé' }));
  const retexted = await f.snapshot();
  await commitConnection(writer, independent, retexted.revision);
  assert.equal(target(await f.snapshot(), 'free-line').text, 'Texte concurrent conservé');
  const edited = await f.snapshot();
  const replacing = connectionCommand(writer.scope, edited, [[target(edited, 'free-line'), { stroke: '#ff00ee' }], [target(edited, 'attached'), { strokeWidth: 3 }]]);
  const old = target(edited, 'free-line');
  await singleConnection(peer, { id: randomUUID(), kind: 'delete', objectId: old.id });
  await singleConnection(peer, { id: randomUUID(), kind: 'create', object: old });
  const reborn = await f.snapshot();
  await reject(writer, replacing, 'object_replaced');
  assert.deepEqual(await f.snapshot(), reborn);
});

test('connection style rejects current classification and workshop restrictions', async t => {
  const rooms = [{ id: 'room-a', type: 'frame', text: 'Salle A', x: -310, y: -560, w: 300, h: 220 },
    { id: 'room-b', type: 'frame', text: 'Salle B', x: 10, y: -560, w: 300, h: 220 }];
  const f = await fixture(t, { classified: true, seeded: [...connectionObjects, ...rooms] });
  const [writer, owner] = await Promise.all([f.open(f.editor, [connectionCapability]), f.open(f.owner, [])]);
  const before = await f.snapshot();
  const command = () => connectionCommand(writer.scope, before, styleChoices(before, ['free-line', 'attached']));
  owner.live.send({ type: 'shared-presentation-start', draftScope: owner.scope });
  const { presentation } = await writer.live.next(message => message.type === 'shared-presentation' && message.presentation);
  await reject(writer, command(), 'connection_style_unavailable');
  owner.live.send({ type: 'shared-presentation-stop', draftScope: owner.scope, id: presentation.id });
  await writer.live.next(message => message.type === 'shared-presentation' && !message.presentation);
  owner.live.send({ type: 'breakout-start', draftScope: owner.scope, rooms: rooms.map(({ id, text }) => ({ frameId: id, name: text })), assignments: [] });
  const { session } = await owner.live.next(message => message.type === 'breakout-state' && message.session);
  await reject(writer, command(), 'connection_style_unavailable');
  owner.live.send({ type: 'breakout-stop', draftScope: owner.scope, id: session.id });
  await owner.live.next(message => message.type === 'breakout-state' && !message.session);
  const round = await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }, 200);
  await reject(writer, command(), 'connection_style_unavailable');
  await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'close', roundId: round.round.id }, 200);
  await f.publishPolicy(true);
  await reject(writer, command(), 'board_replication_restricted');
  assert.deepEqual(await f.snapshot(), before);
  await f.publishPolicy(false);
  await commitConnection(writer, command(), before.revision);
});

test('one connection style command supports 200 long legacy identifiers and rejects 201', { timeout: 20_000 }, async t => {
  const source = connectionObjects.find(object => object.id === 'style-sample');
  const targets = Array.from({ length: 200 }, (_, index) => ({ id: 'l'.repeat(125) + index.toString().padStart(3, '0'),
    type: 'line', x: index * 240, y: 120, w: 200, h: 0, text: `Trait ${index}`, color: '#123456', stroke: '#05a291',
    lineRoute: 'elbow', linePattern: 'dotted', lineStartArrow: 'none', lineEndArrow: 'arrow', strokeWidth: 0,
    opacity: .8, fontWeight: 'normal', fontStyle: 'normal', fontSize: 17, textColor: '#112233' }));
  const f = await fixture(t, { seeded: [source, ...targets] });
  const writer = await f.open(f.editor, [connectionCapability]);
  const before = await f.snapshot();
  const choices = styleChoices(before, targets.map(object => object.id));
  const command = connectionCommand(writer.scope, before, choices);
  assert.ok(Buffer.byteLength(JSON.stringify(command)) <= 512 * 1024);
  await reject(writer, connectionCommand(writer.scope, before, [...choices, [target(before, source.id), { opacity: .75 }]]), 'invalid_request');
  await commitConnection(writer, command, before.revision);
  const styled = await f.snapshot();
  assert.equal(styled.revision, before.revision + 200);
  const inverse = connectionCommand(writer.scope, styled, command.operations.map(op => [target(styled, op.objectId), op.expectedConnectionStyle.fields]));
  await commitConnection(writer, inverse, styled.revision);
  assert.deepEqual(await f.snapshot(), { revision: styled.revision + 200, objects: before.objects });
});

test('connection style checks the current SSO proof and session before fresh writes and receipts', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  const created = Math.floor(Date.now() / 1000) * 1000;
  const expires = created + 600_000;
  const originalHash = '1'.repeat(64), sessionHash = '2'.repeat(64);
  const issuer = 'https://identity.example.test/oidc', subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  let owner, board, organization, now = created;
  const bootstrap = createStore(database.path);
  try {
    owner = bootstrap.createUser('Propriétaire de recette', 'gestionnaire@example.test', 'fixture-unused');
    organization = bootstrap.organizations.create(owner.id, 'Organisation de recette');
    const space = bootstrap.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
    board = bootstrap.importBoard(owner.id, 'Connexions protégées', connectionObjects, {
      placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created',
    });
    bootstrap.replaceSession(null, originalHash, owner.id, created, expires, 'password');
  } finally { bootstrap.close(); }
  const sql = new DatabaseSync(database.path);
  try {
    sql.exec(organizationSsoPolicySchema);
    sql.prepare(`INSERT INTO organization_sso_policies
      (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
      .run(organization.id, issuer, profile.fingerprint, created / 1000);
    sql.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
      .run(issuer, subject, owner.id, new Date(created).toISOString());
  } finally { sql.close(); }
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => now,
  });
  try {
    assert.ok(store.replaceVerifiedOidcSession(originalHash, sessionHash, owner.id, created, expires, {
      issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
      subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject),
    }));
    const principal = { kind: 'member', accountId: owner.id, sessionHash, accountPins: [owner.id] };
    const snapshot = store.liveAdmission(board.id, principal).snapshot;
    const command = connectionCommand(snapshot.draftScope, snapshot, styleChoices(snapshot, ['free-line', 'attached']));
    const ops = atomicUpdateOperations(command.operations);
    const apply = (hash, proof) => store.applyConnectionStyleBatch(board.id, owner.id, ops, command.id, snapshot.draftScope, hash, proof);
    assert.throws(() => apply(originalHash, principal), { code: 'unauthorized' });
    assert.throws(() => apply(sessionHash, null), { code: 'organization_sso_required' });
    const revisions = [snapshot.revision + 1, snapshot.revision + 2];
    assert.deepEqual(apply(sessionHash, principal), { duplicate: false, revisions });
    assert.deepEqual(apply(sessionHash, principal), { duplicate: true, revisions });
    now += 121_000;
    assert.throws(() => apply(sessionHash, principal), { code: 'organization_sso_required' });
    assert.throws(() => store.applyConnectionStyleBatch(board.id, owner.id, ops.map(op => ({ ...op, id: randomUUID() })), randomUUID(),
      snapshot.draftScope, sessionHash, principal), { code: 'organization_sso_required' });
    now = created;
    assert.equal(store.liveAdmission(board.id, principal).snapshot.revision, revisions.at(-1));
  } finally { store.close(); }
});

test('the exact prior server rejects the dedicated command and shares complete connection style changes safely', {
  timeout: 20_000, skip: !process.env.MONAPP_CONNECTION_STYLE_PREVIOUS,
}, async t => {
  const { createMonAppServer } = await import(pathToFileURL(process.env.MONAPP_CONNECTION_STYLE_PREVIOUS).href);
  const oldServer = async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  };
  const f = await fixture(t, { seeded: connectionObjects });
  const replica = await f.openReplica(oldServer);
  const writer = await f.open(f.editor, [connectionCapability]);
  const old = await f.open(f.editor, [connectionCapability], replica);
  assert.equal(old.snapshot.connectionStyleBatches, undefined);
  const original = await f.snapshot();
  const stale = connectionCommand(writer.scope, original, styleChoices(original, ['free-line', 'attached']));
  await singleConnection(old, update('free-line', { color: '#334499' }));
  const recolored = await f.snapshot(replica);
  await reject(writer, stale, 'connection_style_changed');
  assert.deepEqual(await f.snapshot(), recolored);
  const current = connectionCommand(writer.scope, recolored, styleChoices(recolored, ['free-line', 'attached']));
  await commitConnection(writer, current, recolored.revision);
  const styled = await f.snapshot(replica);
  assert.deepEqual(styled.objects, current.operations.reduce(applyOperation, recolored.objects));
  const oldRead = await f.open(f.viewer, [], replica);
  assert.deepEqual(oldRead.snapshot.objects, styled.objects);
  const { expectedConnectionStyle, ...reused } = current.operations[0];
  old.live.send({ type: 'op', draftScope: old.scope, op: reused });
  assert.equal((await old.live.next(message => message.opId === reused.id)).code, 'operation_id_conflict');
  const undo = connectionCommand(writer.scope, styled, current.operations.map(op => [target(styled, op.objectId), op.expectedConnectionStyle.fields]));
  await commitConnection(writer, undo, styled.revision);
  assert.deepEqual((await f.snapshot(replica)).objects, recolored.objects);
  const afterUndo = await f.open(f.viewer, [], replica);
  assert.deepEqual(afterUndo.snapshot.objects, recolored.objects);
  const scene = await f.snapshot();
  const replaced = connectionCommand(old.scope, scene, [[target(scene, 'free-line'), { stroke: '#081234' }]]);
  await singleConnection(old, { id: randomUUID(), kind: 'delete', objectId: 'free-line' });
  await singleConnection(old, { id: randomUUID(), kind: 'create', object: { ...target(scene, 'shape'), id: 'free-line' } });
  const recreated = await f.snapshot(replica);
  old.live.send(replaced);
  assert.equal((await old.live.next(message => message.type === 'error' && !message.opId)).code, 'invalid_request');
  assert.deepEqual(await f.snapshot(), recreated);
  await reject(writer, replaced, 'object_replaced');
  assert.deepEqual(await f.snapshot(replica), recreated);
});
