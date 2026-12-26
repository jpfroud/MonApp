import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { layerSteps } from '../../src/layer-step.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const event = (client, id) => client.socket.next(message => message.type === 'op' && message.op.id === id);
async function refused(client, batch, code) {
  client.socket.send(batch);
  const error = await client.socket.next(message => message.type === 'batch-error' && message.id === batch.id);
  assert.equal(error.code, code, error.message);
}

test('layer step checks the editor, negotiated scope, stable order, locks, concurrency and exact replay', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Lise', 'Jean'].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id },
  });
  const objects = Array.from('DCBA', (id, index) => ({ id, type: 'rect', x: 120 * index, y: 30, w: 70, h: 60 }));
  const imported = await call('/api/boards/import', 'POST', { name: 'Ordre des objets', objects });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = '/api/boards/' + id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function snapshot() {
    const { data: { objects, revision } } = await call(path);
    return { objects, revision };
  }
  async function open(user, negotiate = true) {
    const socket = connectBoard(app.url, id, user.cookie, negotiate ? [['account', user.id], ['layerStepBatches', '1']] : []);
    await socket.open;
    return { socket, initial: await socket.next(message => message.type === 'snapshot') };
  }
  const [member, peer, reader] = await Promise.all([open(editor), open(owner, false), open(viewer)]);
  assert.equal(member.initial.layerStepBatches, true);
  assert.equal(peer.initial.layerStepBatches, undefined);

  const build = ({ objects, revision }, index = 1) => {
    const { guard, changes } = layerSteps(objects, objects[index], revision).forward;
    return { type: 'op-batch-layer-step', id: randomUUID(), draftScope: member.initial.draftScope, layerStep: guard,
      operations: changes.map(({ objectId, patch }) => update(objectId, patch)) };
  };
  const initial = await snapshot();
  const command = build(initial);
  assert.equal(command.operations.length, 2);
  await refused(peer, { ...command, draftScope: peer.initial.draftScope }, 'invalid_request');
  await refused(reader, { ...command, draftScope: reader.initial.draftScope ?? randomUUID() }, 'write_scope_changed');
  await refused(member, { ...build(initial), draftScope: randomUUID() }, 'write_scope_changed');
  for (const patch of [{ layer: 1e8 + 1 }, { x: 1 }, { layer: 2, y: 1 }]) {
    await refused(member, { ...build(initial), operations: [update('C', patch)] }, 'invalid_request');
  }
  await refused(member, { ...build(initial), operations: [update('C', { layer: 2 })] }, 'layer_step_changed');
  assert.deepEqual(await snapshot(), initial);

  member.socket.send(command);
  for (const op of command.operations) assert.deepEqual((await event(reader, op.id)).op, op);
  const moved = await snapshot();
  assert.equal(moved.revision, initial.revision + 2);
  assert.deepEqual([...moved.objects].sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0)).map(item => item.id), [...'DBCA']);
  member.socket.send(command);
  const replay = await member.socket.next(message => message.type === 'ack' && message.opId === command.operations[1].id);
  assert.equal(replay.revision, moved.revision);
  await refused(member, { ...command, id: randomUUID() }, 'operation_id_conflict');
  assert.deepEqual(await snapshot(), moved);

  async function change(objectId, patch) {
    const op = update(objectId, patch);
    peer.socket.send({ type: 'op', draftScope: peer.initial.draftScope, op });
    await event(member, op.id);
    return snapshot();
  }
  const stale = build(moved, 0);
  const concurrent = await change('A', { layer: -4 });
  await refused(member, stale, 'layer_step_changed');
  assert.deepEqual(await snapshot(), concurrent);
  const pending = build(concurrent, 0);
  const locked = await change('D', { locked: true });
  const refresh = state => ({ ...pending, id: randomUUID(),
    operations: pending.operations.map(op => update(op.objectId, op.patch)), layerStep: { ...pending.layerStep, observedRevision: state.revision } });
  await refused(member, refresh(locked), 'object_locked');
  assert.deepEqual(await snapshot(), locked);
  const grouped = await change('D', { locked: false, groupId: 'group' });
  await refused(member, refresh(grouped), 'layer_step_changed');
  assert.deepEqual(await snapshot(), grouped);
});
