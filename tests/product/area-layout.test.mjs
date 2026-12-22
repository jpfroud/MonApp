import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const area = { id: 'zone', type: 'frame', text: 'Atelier', x: 100, y: 100, w: 400, h: 300, fill: '#bde9e1' };
const note = (id, x, y, fields) => ({ id, type: 'sticky', text: id, x, y, w: 100, h: 100, frameParentId: area.id, ...fields });
const notes = [note('b', 300, 130), note('a', 130, 150), note('c', 180, 290)];

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all([account(app.url, 'Lou Zone'), account(app.url, 'Camille Lecture')]);
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-MonApp-Account': user.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Dispositions', objects });
  assert.equal(imported.status, 201);
  const path = '/api/boards/' + imported.data.board.id;
  assert.equal((await call(owner, path + '/share', 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  const snapshot = async () => (await call(owner, path)).data;
  return { owner, reader, snapshot,
    apply: (user, body) => call(user, path + '/area-layouts', 'POST', body),
    open: async user => {
      const connection = connectBoard(app.url, imported.data.board.id, user.cookie, [['account', user.id]]);
      await connection.open;
      return { ...connection, initial: await connection.next(message => message.type === 'snapshot') };
    },
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

const find = (scene, id) => scene.objects.find(object => object.id === id);
const positions = scene => Object.fromEntries(['a', 'b', 'c'].map(id => [id, [find(scene, id).x, find(scene, id).y, find(scene, id).frameParentId]]));

function toGrid(scene, noteIds = ['a', 'b', 'c']) {
  const { x, y, w, h, frameParentId } = find(scene, area.id);
  const expected = { x, y, w, h, parentId: frameParentId ?? null, noteIds: null,
    notes: scene.objects.filter(object => object.frameParentId === area.id).map(({ id, x, y }) => ({ id, x, y })) };
  return { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision, areaId: area.id, expected,
    next: { ...expected, parentId: null, noteIds } };
}

test('a free area becomes a grid in place, and undo gives every note its position back', async t => {
  const f = await fixture(t, [{ id: 'dehors', type: 'frame', text: 'Grande', x: 0, y: 0, w: 900, h: 900 }, { ...area, frameParentId: 'dehors' }, ...notes]);
  const initial = await f.snapshot();
  const peer = await f.open(f.reader);
  assert.equal(peer.initial.areaLayouts, true);
  const command = toGrid(initial);
  assert.equal((await f.apply(f.reader, command)).status, 403);
  const reply = await f.apply(f.owner, command);
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  const received = await peer.next(message => message.type === 'op' && message.op.objectId === area.id);
  assert.deepEqual(received.op.patch.gridArea, { version: 1, noteIds: ['a', 'b', 'c'] });

  const grid = await f.snapshot();
  const { gridArea, text, fill, frameParentId } = find(grid, area.id);
  assert.deepEqual({ gridArea, text, fill, parent: frameParentId ?? null },
    { gridArea: { version: 1, noteIds: ['a', 'b', 'c'] }, text: 'Atelier', fill: '#bde9e1', parent: null });
  assert.deepEqual(positions(grid), { a: [120, 120, 'zone'], b: [244, 120, 'zone'], c: [368, 120, 'zone'] });
  assert.deepEqual((await f.apply(f.owner, command)).data, reply.data);
  assert.equal((await f.snapshot()).revision, grid.revision);

  await f.restart();
  const undone = await f.apply(f.owner, { ...reply.data.receipt.inverse, id: randomUUID(), draftScope: initial.draftScope });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const free = await f.snapshot();
  assert.deepEqual(free.objects, initial.objects);
  const redone = await f.apply(f.owner, { ...undone.data.receipt.inverse, id: randomUUID(), draftScope: initial.draftScope });
  assert.equal(redone.status, 200);
  assert.deepEqual((await f.snapshot()).objects, grid.objects);
});

test('a grid turned free leaves its notes in place and lets them move alone', async t => {
  const f = await fixture(t, [area, ...notes]);
  const made = await f.apply(f.owner, toGrid(await f.snapshot()));
  const grid = await f.snapshot();
  const { expected } = made.data.receipt.inverse;
  const freed = await f.apply(f.owner, { id: randomUUID(), draftScope: grid.draftScope, observedRevision: grid.revision, areaId: area.id,
    expected, next: { ...expected, noteIds: null } });
  assert.equal(freed.status, 200, JSON.stringify(freed.data));
  const free = await f.snapshot();
  assert.deepEqual(positions(free), positions(grid));
  assert.equal(Object.hasOwn(find(free, area.id), 'gridArea'), false);

  const editor = await f.open(f.owner);
  const moved = find(free, 'a');
  editor.send({ type: 'op', draftScope: free.draftScope, op: { id: randomUUID(), kind: 'update', objectId: 'a', patch: { x: moved.x + 7 },
    expectedFrameLayout: { x: moved.x, y: moved.y, parentId: area.id } } });
  await editor.next(message => message.type === 'op' && message.op.objectId === 'a');
  assert.equal(find(await f.snapshot(), 'a').x, moved.x + 7);
});

test('a layout change refuses stale, locked, and unsupported contents without writing', async t => {
  for (const [label, objects, change, status] of [
    ['périmé', [area, ...notes], command => { command.expected.notes[0].x += 1; }, 409],
    ['incomplet', [area, ...notes], command => {
      for (const side of [command.expected, command.next]) side.notes = side.notes.filter(item => item.id !== 'c');
      command.next.noteIds = ['a', 'b'];
    }, 409],
    ['ordre inconnu', [area, ...notes], command => { command.next.noteIds = ['a', 'b', 'x']; }, 400],
    ['déjà libre', [area, ...notes], command => { command.next.noteIds = null; }, 400],
    ['verrouillé', [area, ...notes.slice(0, 2), { ...notes[2], locked: true }], () => {}, 409],
    ['autre objet', [area, ...notes.slice(0, 2), { ...notes[2], type: 'rect' }], () => {}, 409],
  ]) {
    await t.test(label, async t => {
      const f = await fixture(t, objects);
      const scene = await f.snapshot();
      const command = toGrid(scene);
      change(command);
      assert.equal((await f.apply(f.owner, command)).status, status);
      assert.deepEqual((await f.snapshot()).objects, scene.objects);
    });
  }
});
