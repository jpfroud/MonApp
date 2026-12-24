import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { contentOfArea } from '../../server/grid-area-settle.mjs';
import { newPlanner } from '../../server/planner.mjs';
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
    send: async (connection, op) => {
      const draftScope = connection.initial.draftScope;
      connection.send({ type: 'op', draftScope, op: { id: randomUUID(), ...op } });
      return connection.next(message => message.type === 'op' && message.op.objectId === (op.objectId ?? op.object.id) || message.type === 'op' && message.op.object?.id === op.object?.id);
    },
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

const find = (scene, id) => scene.objects.find(object => object.id === id);
const positions = scene => Object.fromEntries(['a', 'b', 'c'].map(id => [id, [find(scene, id).x, find(scene, id).y, find(scene, id).frameParentId]]));

function toGrid(scene, noteIds = ['a', 'b', 'c']) {
  const { x, y, w, h, frameParentId } = find(scene, area.id);
  const expected = { x, y, w, h, parentId: frameParentId ?? null, noteIds: null,
    notes: contentOfArea(scene.objects, area.id).map(({ id, x, y }) => ({ id, x, y })) };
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

test('undo survives a recreated note and a missing parent area', async t => {
  const f = await fixture(t, [{ id: 'dehors', type: 'frame', text: 'Grande', x: 0, y: 0, w: 900, h: 900 }, { ...area, frameParentId: 'dehors' }, ...notes]);
  const made = await f.apply(f.owner, toGrid(await f.snapshot()));
  assert.equal(made.status, 200);
  const grid = await f.snapshot();
  const { inverse } = made.data.receipt;
  const again = scope => ({ ...inverse, id: randomUUID(), draftScope: scope });
  const freed = await f.apply(f.owner, again(grid.draftScope));
  assert.equal(freed.status, 200);
  const editor = await f.open(f.owner);
  const note = find(await f.snapshot(), 'a');
  await f.send(editor, { kind: 'delete', objectId: 'a' });
  const { frameParentId } = note;
  await f.send(editor, { kind: 'create', object: note });
  assert.equal(find(await f.snapshot(), 'a')?.frameParentId, frameParentId);
  const redone = await f.apply(f.owner, { ...freed.data.receipt.inverse, id: randomUUID(), draftScope: grid.draftScope });
  assert.equal(redone.status, 200, JSON.stringify(redone.data));

  await f.send(editor, { kind: 'delete', objectId: 'dehors' });
  const undone = await f.apply(f.owner, { ...redone.data.receipt.inverse, id: randomUUID(), draftScope: grid.draftScope });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const free = find(await f.snapshot(), area.id);
  assert.deepEqual([free.x, free.w, free.h, free.frameParentId ?? null, free.gridArea], [area.x, area.w, area.h, null, undefined]);
  assert.equal(undone.data.receipt.inverse.expected.parentId, null);
});

test('a layout change refuses stale, locked, and unsupported contents without writing', async t => {
  for (const [label, objects, change, code] of [
    ['périmé', [area, ...notes], command => { command.expected.notes[0].x += 1; }, 'grid_area_changed'],
    ['incomplet', [area, ...notes], command => {
      for (const side of [command.expected, command.next]) side.notes = side.notes.filter(item => item.id !== 'c');
      command.next.noteIds = ['a', 'b'];
    }, 'grid_area_changed'],
    ['ordre inconnu', [area, ...notes], command => { command.next.noteIds = ['a', 'b', 'x']; }],
    ['déjà libre', [area, ...notes], command => { command.next.noteIds = null; }],
    ['verrouillé', [area, ...notes.slice(0, 2), { ...notes[2], locked: true }], () => {}, 'object_locked'],
    ['planificateur dans la zone', [area, ...notes.slice(0, 2), { ...notes[2], type: 'frame', points: newPlanner({ x: 0, y: 0 }, randomUUID).zone.points }], () => {}, 'area_layout_unavailable'],
    ['forme rangée comme un post-it', [area, ...notes.slice(0, 2), { ...notes[2], type: 'rect' }], () => {}],
  ]) {
    await t.test(label, async t => {
      const f = await fixture(t, objects);
      const scene = await f.snapshot();
      const command = toGrid(scene);
      change(command);
      const refused = await f.apply(f.owner, command);
      assert.equal(refused.status, code ? 409 : 400);
      if (code) assert.equal(refused.data.code, code);
      assert.deepEqual((await f.snapshot()).objects, scene.objects);
    });
  }
});

test('an area holding a mind map and another area becomes a grid, and undo returns them', async t => {
  const inside = { frameParentId: area.id };
  const f = await fixture(t, [area, ...notes,
    { id: 'sujet', type: 'rect', text: 'Sujet', x: 130, y: 300, w: 60, h: 40, mindMapParentId: null, ...inside },
    { id: 'idee', type: 'rect', text: 'Idée', x: 230, y: 340, w: 60, h: 40, mindMapParentId: 'sujet', ...inside },
    { id: 'petite', type: 'frame', text: '', x: 300, y: 300, w: 90, h: 90, ...inside },
    { id: 'dedans', type: 'sticky', text: 'Dedans', x: 310, y: 310, w: 50, h: 50, frameParentId: 'petite' }]);
  const initial = await f.snapshot();
  const reply = await f.apply(f.owner, toGrid(initial));
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  const grid = await f.snapshot();
  const moved = id => [find(grid, id).x - find(initial, id).x, find(grid, id).y - find(initial, id).y];
  assert.deepEqual(find(grid, area.id).gridArea.noteIds, ['a', 'b', 'c']);
  assert.deepEqual(moved('idee'), moved('sujet'));
  assert.deepEqual(moved('dedans'), moved('petite'));
  assert.equal(find(grid, 'dedans').frameParentId, 'petite');
  const undone = await f.apply(f.owner, { id: randomUUID(), draftScope: grid.draftScope, ...reply.data.receipt.inverse });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const byId = scene => Object.fromEntries(scene.objects.map(object => [object.id, object]));
  assert.deepEqual(byId(await f.snapshot()), byId(initial));
});

test('a mixed area becomes a grid with its other objects below, and undo returns them', async t => {
  const others = [
    { id: 'texte', type: 'text', text: 'Consigne', x: 130, y: 110, w: 120, h: 30, frameParentId: area.id },
    { id: 'forme', type: 'rect', text: '', x: 300, y: 330, w: 80, h: 60, frameParentId: area.id },
  ];
  const f = await fixture(t, [area, ...notes, ...others]);
  const initial = await f.snapshot();
  const reply = await f.apply(f.owner, toGrid(initial));
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  const grid = await f.snapshot();
  // Trois post-it de 100 tiennent sur un rang : les autres objets commencent sous lui, l’un après l’autre.
  assert.deepEqual([find(grid, 'texte').x, find(grid, 'texte').y, find(grid, 'forme').x, find(grid, 'forme').y], [130, 244, 300, 298]);
  assert.equal(find(grid, area.id).h, 298 + 60 + 20 - 100);
  assert.deepEqual(find(grid, area.id).gridArea.noteIds, ['a', 'b', 'c']);
  const back = { id: randomUUID(), draftScope: grid.draftScope, ...reply.data.receipt.inverse };
  const undone = await f.apply(f.owner, back);
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const byId = scene => Object.fromEntries(scene.objects.map(object => [object.id, object]));
  const free = await f.snapshot();
  assert.deepEqual(byId(free), byId(initial));
  const redone = await f.apply(f.owner, { id: randomUUID(), draftScope: free.draftScope, ...undone.data.receipt.inverse });
  assert.equal(redone.status, 200, JSON.stringify(redone.data));
  assert.deepEqual(byId(await f.snapshot()), byId(grid));
});

test('an area holding a planner, a split group or a locked shape stays free', async t => {
  const shape = { id: 'forme', type: 'rect', text: '', x: 130, y: 320, w: 80, h: 60, frameParentId: area.id };
  for (const [objects, code] of [
    [[{ id: 'petite', type: 'frame', text: '', x: 120, y: 320, w: 60, h: 60, frameParentId: area.id, points: newPlanner({ x: 0, y: 0 }, randomUUID).zone.points }], 'area_layout_unavailable'],
    [[{ ...shape, locked: true }], 'object_locked'],
    [[{ ...shape, groupId: 'g' }, { ...shape, id: 'seule', x: 900, frameParentId: undefined, groupId: 'g' }], 'frame_layout_changed'],
  ]) {
    const f = await fixture(t, [area, ...notes, ...objects.map(({ frameParentId, ...object }) => ({ ...object, ...(frameParentId && { frameParentId }) }))]);
    const refused = await f.apply(f.owner, toGrid(await f.snapshot()));
    assert.equal(refused.status, 409, JSON.stringify(refused.data));
    assert.equal(refused.data.code ?? refused.data.error?.code ?? refused.data.error, code, JSON.stringify(refused.data));
  }
});
