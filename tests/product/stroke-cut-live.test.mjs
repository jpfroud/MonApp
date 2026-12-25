import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const line = (id, fields = {}) => ({ id, type: 'pen', x: 0, y: 0, w: 100, h: 0, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], strokeWidth: 4, ...fields });
const create = object => ({ id: randomUUID(), kind: 'create', object });
const remove = objectId => ({ id: randomUUID(), kind: 'delete', objectId });
const shorten = (objectId, w = 40) => ({ id: randomUUID(), kind: 'update', objectId, patch: { x: 0, y: 0, w, h: 0, points: [{ x: 0, y: 0 }, { x: w, y: 0 }] } });
const cut = (id, fields) => [shorten(id), create(line(`${id}-reste`, { x: 60, w: 40, points: [{ x: 0, y: 0 }, { x: 40, y: 0 }], ...fields }))];

async function board(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, viewer] = await Promise.all(['Inès', 'Maël', 'Zoé'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Gomme', objects });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const path = `/api/boards/${imported.data.board.id}`;
  for (const [user, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  async function open(user) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.equal(snapshot.strokeCuts, true);
    return { ...live, draftScope: snapshot.draftScope };
  }
  const [writer, other, reader] = [await open(owner), await open(editor), await open(viewer)];
  async function scene() {
    const { data } = await call(owner, path);
    return { revision: data.revision, objects: new Map(data.objects.map(object => [object.id, object])) };
  }
  async function command(operations, observedRevision, { socket = writer, received = 'op', scope = socket.draftScope, id = randomUUID() } = {}) {
    socket.send({ type: 'op-batch-stroke-cut', id, draftScope: scope, observedRevision, operations });
    return socket.next(message => message.id === id || message.type === received && (message.op?.id ?? message.opId) === operations.at(-1)?.id);
  }
  async function edit(fields, socket = other) {
    const op = { id: randomUUID(), ...fields };
    socket.send({ type: 'op', op });
    const reply = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(reply.type, 'op', reply.message);
  }
  async function refuse(operations, revision, code, options) {
    const before = await scene();
    const reply = await command(operations, revision, options);
    assert.equal(reply.type, 'batch-error', JSON.stringify(reply));
    assert.equal(reply.code, code, reply.message);
    assert.deepEqual(await scene(), before, 'rien n’est écrit');
  }
  return { call, command, edit, other, owner, path, reader, refuse, scene, writer };
}

test('une coupe s’écrit une fois, se rejoue sans doubler les restes, et une seconde gomme en retard ne passe pas', { timeout: 20_000 }, async t => {
  const { command, other, reader, refuse, scene } = await board(t, [line('trait'), line('voisin', { y: 50 })]);
  const { revision } = await scene();
  await refuse(cut('trait'), revision, 'write_scope_changed', { socket: reader, scope: 'une-autre-portee' });
  await refuse(cut('trait'), revision, 'invalid_request', { socket: reader, scope: null });
  await refuse(cut('trait'), revision, 'write_scope_changed', { scope: 'une-autre-portee' });
  const [operations, id] = [cut('trait'), randomUUID()];
  assert.equal((await command(operations, revision, { id })).type, 'op');
  const after = await scene();
  assert.deepEqual([after.objects.get('trait').w, after.objects.get('trait-reste').x, after.objects.size], [40, 60, 3]);
  assert.equal((await command(operations, revision, { id, received: 'ack' })).type, 'ack');
  assert.deepEqual(await scene(), after, 'une réponse perdue se rejoue sans rien refaire');
  await refuse([shorten('trait', 20), create(line('double'))], revision, 'stroke_cut_changed', { socket: other });
  await refuse([shorten('voisin'), remove('trait')], revision, 'stroke_cut_changed', { socket: other });
  await refuse([shorten('voisin')], after.revision + 1, 'stroke_cut_changed');
});

test('un trait verrouillé, un autre objet ou une zone verrouillée refuse tout le passage', { timeout: 20_000 }, async t => {
  const { edit, refuse, scene } = await board(t, [line('libre'), line('tenu'), { id: 'forme', type: 'rect', x: 0, y: 900, w: 80, h: 80 },
    { id: 'zone', type: 'frame', x: 1000, y: 0, w: 640, h: 400, text: 'Zone', locked: true }, line('dedans', { x: 1100, y: 100, frameParentId: 'zone' })]);
  await edit({ kind: 'update', objectId: 'tenu', patch: { locked: true } });
  const { revision } = await scene();
  await refuse([shorten('libre'), remove('tenu')], revision, 'object_locked');
  await refuse([shorten('libre'), shorten('tenu')], revision, 'object_locked');
  await refuse([shorten('libre'), remove('forme')], revision, 'invalid_request');
  await refuse([shorten('libre'), remove('absent')], revision, 'stroke_cut_changed');
  await refuse([...cut('libre'), create(line('reste-dedans', { x: 1160, y: 100, w: 40, points: [{ x: 0, y: 0 }, { x: 40, y: 0 }], frameParentId: 'zone' }))], revision, 'object_locked');
});

test('un outil Dessiner retiré par l’animateur ferme aussi la coupe', { timeout: 20_000 }, async t => {
  const { call, owner, other, path, refuse, scene, writer } = await board(t, [line('trait')]);
  const closed = await call(owner, `${path}/workshop/tools?participantTools=1`, 'PATCH', { draftScope: writer.draftScope, expectedVersion: 0, active: true, hidden: ['drawing'] });
  assert.equal(closed.status, 200, JSON.stringify(closed.data));
  await refuse(cut('trait'), (await scene()).revision, 'workshop_tool_restricted', { socket: other });
});
