import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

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

async function fixture(t, { classified = false } = {}) {
  const database = await temporaryDatabase();
  const sockets = [];
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await app?.close(); app = undefined; }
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
    ({ board } = await call(owner, '/api/boards/import', 'POST', { name: 'Styles natifs', objects }, 201));
  }
  const path = `/api/boards/${board.id}`;
  if (classified) {
    const initial = await open(owner);
    for (const object of objects) {
      const op = { id: randomUUID(), kind: 'create', object };
      initial.live.send({ type: 'op', op, draftScope: initial.scope });
      const sent = await initial.live.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(sent.type, 'op', sent.code);
    }
  } else {
    for (const [actor, role] of [[editor, 'editor'], [viewer, 'viewer']]) await call(owner, `${path}/share`, 'POST', { email: actor.email, role }, 200);
  }
  return { owner, editor, viewer, open, publishPolicy,
    async snapshot() {
      const response = await request(app.url, path, { cookie: viewer.cookie });
      assert.equal(response.status, 200);
      const { revision, objects } = response.data;
      return { revision, objects };
    },
    async restart() { await stop(); app = await start(); },
  };

  async function open(actor) {
    const live = connectBoard(app.url, board.id, actor.cookie);
    sockets.push(live);
    const packets = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'op' || message.type === 'ops') packets.push(message);
    });
    await live.open;
    const { draftScope, revision } = await live.next(event => event.type === 'snapshot');
    return { live, scope: draftScope, revision, async drain() {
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
