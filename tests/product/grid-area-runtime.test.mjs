import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sticky = (id, x, y, w, h) => ({ id, type: 'sticky', text: id, x, y, w, h, fill: '#bde9e1' });
const find = (snapshot, id) => snapshot.objects.find(object => object.id === id);
const areaGeometry = ({ x, y, w, h, text, gridArea }) => ({ x, y, w, h, text, noteIds: gridArea.noteIds });

function changeArea(snapshot, id, patch) {
  const frame = find(snapshot, id);
  const expected = frame ? areaGeometry(frame) : null;
  if (patch === null) return { id, expected, next: null };
  const { h: _height, ...editable } = expected ?? {};
  return { id, expected, next: { ...editable, ...patch } };
}

function observeNote(snapshot, id, outside) {
  const { x, y, w, h, frameParentId } = find(snapshot, id);
  return { id, expected: { x, y, w, h, parentId: frameParentId ?? null }, ...(outside && { outside }) };
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => {
    try { await app.close(); } finally { await database.close(); }
  });

  const [owner, editor, reader] = await Promise.all(['Lou Grille', 'Sacha Édition', 'Camille Lecture'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, pin = user.id) => request(app.url, path, {
    cookie: user.cookie, method, body, headers: pin === null ? {} : { 'X-MonApp-Account': pin },
  });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Zones en grille', objects });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = '/api/boards/' + id;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: user.email, role })).status, 200);
  }

  async function snapshot(user = reader) {
    const reply = await call(user, path);
    assert.equal(reply.status, 200);
    return reply.data;
  }

  async function open(user) {
    const connection = connectBoard(app.url, id, user.cookie, [['account', user.id]]);
    await connection.open;
    const initial = await connection.next(message => message.type === 'snapshot');
    return { ...connection, initial };
  }

  return { owner, editor, reader, snapshot, open,
    apply: (user, body, pin = user.id) => call(user, path + '/grid-areas', 'POST', body, pin),
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

function expectArea(snapshot, id, geometry, noteIds) {
  const frame = find(snapshot, id);
  assert.equal(frame.type, 'frame');
  assert.deepEqual(frame.gridArea, { version: 1, noteIds });
  assert.deepEqual(areaGeometry(frame), { ...geometry, noteIds });
}

function expectPosition(snapshot, note, x, y, parentId) {
  const item = find(snapshot, note.id);
  assert.deepEqual({ ...item, frameParentId: item.frameParentId ?? null }, { ...note, x, y, frameParentId: parentId });
}

test('live grid areas grow, wrap, reorder, release notes and replay their committed receipt after restart', { timeout: 16_000 }, async t => {
  const a = sticky('a', 30, 50, 90, 65);
  const b = sticky('b', 170, 55, 100, 82);
  const c = sticky('c', 35, 185, 124, 48);
  const notes = [a, b, c];
  const f = await fixture(t, notes);
  const viewer = await f.open(f.reader);
  const initial = await f.snapshot(f.owner);
  assert.equal(initial.gridAreas, true);
  assert.equal(viewer.initial.gridAreas, true);
  assert.equal(viewer.initial.draftScope, undefined);

  const broadcasts = [];
  viewer.socket.on('message', raw => {
    const message = JSON.parse(String(raw));
    if (message.type === 'ops') broadcasts.push(message);
  });
  let current = initial;
  const areaId = 'layout';
  const base = { x: 300, y: 100, w: 320, text: 'Sujets à trier' };

  async function commit(change) {
    const command = { id: randomUUID(), draftScope: initial.draftScope, ...change };
    const previousRevision = current.revision;
    const reply = await f.apply(f.owner, command);
    assert.equal(reply.status, 200, JSON.stringify(reply.data));
    const { receipt } = reply.data;
    assert.equal(receipt.id, command.id);
    assert.equal(receipt.firstRevision, previousRevision + 1);
    assert.equal(receipt.inverse.observedRevision, receipt.lastRevision);
    await viewer.next(message => message.type === 'op' && message.revision === receipt.lastRevision);
    const delivered = broadcasts.at(-1);
    assert.equal(delivered.operations[0].revision, receipt.firstRevision);
    assert.equal(delivered.operations.at(-1).revision, receipt.lastRevision);
    assert.equal(Object.hasOwn(delivered, 'receipt'), false);
    assert.equal(Object.hasOwn(delivered, 'draftScope'), false);
    assert.equal(delivered.operations.some(({ op }) => Object.hasOwn(op, 'expectedFrameLayout') || Object.hasOwn(op, 'expected')), false);
    current = await f.snapshot();
    assert.equal(current.revision, receipt.lastRevision);
    return { command, receipt };
  }

  function edit(patch, outside = new Map(), memberNotes = notes) {
    return commit({ observedRevision: current.revision, areas: [changeArea(current, areaId, patch)],
      notes: memberNotes.map(note => observeNote(current, note.id, outside.get(note.id))) });
  }

  await edit({ ...base, noteIds: [] }, new Map(), []);
  expectArea(current, areaId, { ...base, h: 80 }, []);
  const areaCreation = broadcasts.at(-1).operations.find(({ op }) => op.object?.id === areaId);
  assert.deepEqual(areaCreation?.op.object.gridArea, { version: 1, noteIds: [] });

  await edit({ noteIds: [a.id, b.id, c.id] });
  expectArea(current, areaId, { ...base, h: 194 }, [a.id, b.id, c.id]);
  expectPosition(current, a, 320, 120, areaId);
  expectPosition(current, b, 468, 120, areaId);
  expectPosition(current, c, 320, 226, areaId);

  await edit({ w: 470 });
  expectArea(current, areaId, { ...base, w: 470, h: 122 }, [a.id, b.id, c.id]);
  expectPosition(current, c, 616, 120, areaId);

  await edit({ noteIds: [c.id, a.id, b.id] });
  expectArea(current, areaId, { ...base, w: 470, h: 122 }, [c.id, a.id, b.id]);
  expectPosition(current, c, 320, 120, areaId);
  expectPosition(current, a, 468, 120, areaId);
  expectPosition(current, b, 616, 120, areaId);

  await edit({ w: 180 });
  expectArea(current, areaId, { ...base, w: 180, h: 283 }, [c.id, a.id, b.id]);
  expectPosition(current, c, 320, 120, areaId);
  expectPosition(current, a, 320, 192, areaId);
  expectPosition(current, b, 320, 281, areaId);

  const exit = await edit({ noteIds: [a.id, b.id] }, new Map([[c.id, { x: 62, y: 510, parentId: null }]]));
  expectArea(current, areaId, { ...base, w: 180, h: 211 }, [a.id, b.id]);
  expectPosition(current, c, 62, 510, null);

  const { receipt: inverseExit } = await commit(exit.receipt.inverse);
  expectArea(current, areaId, { ...base, w: 180, h: 283 }, [c.id, a.id, b.id]);
  expectPosition(current, c, 320, 120, areaId);
  await commit(inverseExit.inverse);

  await edit({ noteIds: [] }, new Map([[a.id, { x: 15, y: 40, parentId: null }],
    [b.id, { x: 165, y: 50, parentId: null }]]), [a, b]);
  expectArea(current, areaId, { ...base, w: 180, h: 80 }, []);
  expectPosition(current, a, 15, 40, null);
  expectPosition(current, b, 165, 50, null);
  expectPosition(current, c, 62, 510, null);
  const completed = current;

  await f.restart();
  assert.deepEqual(await f.snapshot(), completed);
  assert.deepEqual(await f.apply(f.owner, exit.command), { status: 200, data: { receipt: exit.receipt }, cookie: undefined });
  assert.deepEqual(await f.snapshot(), completed);
});

test('grid area commands guard the account and concurrent geometry and undo creation from selected notes', {
  timeout: 16_000,
}, async t => {
  const a = sticky('a', 60, 70, 90, 65);
  const b = sticky('b', 210, 80, 110, 82);
  const f = await fixture(t, [a, b]);
  const peer = await f.open(f.editor);
  const initial = await f.snapshot(f.owner);
  const { draftScope } = initial;
  const id = 'selection-layout';
  const area = { x: 340, y: 160, w: 300, text: 'Notes sélectionnées', noteIds: [a.id, b.id] };
  const create = snapshot => ({ id: randomUUID(), draftScope, observedRevision: snapshot.revision,
    areas: [changeArea(snapshot, id, area)], notes: [observeNote(snapshot, a.id), observeNote(snapshot, b.id)] });

  const stale = create(initial);
  assert.equal((await f.apply(f.reader, stale)).status, 403);
  const wrongAccount = await f.apply(f.owner, stale, f.editor.id);
  assert.equal(wrongAccount.status, 403);
  assert.equal(wrongAccount.data.code, 'grid_area_account_changed');
  assert.deepEqual((await f.snapshot(f.owner)).objects, initial.objects);

  const edit = { id: randomUUID(), kind: 'update', objectId: b.id, patch: { w: 117 } };
  peer.send({ type: 'op', draftScope: peer.initial.draftScope, op: edit });
  await peer.next(message => message.type === 'op' && message.op.id === edit.id);
  const changed = await f.snapshot(f.owner);
  const rejected = await f.apply(f.owner, stale);
  assert.equal(rejected.status, 409);
  assert.equal(rejected.data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(f.owner), changed);

  const accepted = await f.apply(f.owner, create(changed));
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  const created = await f.snapshot();
  expectArea(created, id, { x: area.x, y: area.y, w: area.w, h: 122, text: area.text }, area.noteIds);
  const undo = await f.apply(f.owner, { id: randomUUID(), draftScope, ...accepted.data.receipt.inverse });
  assert.equal(undo.status, 200, JSON.stringify(undo.data));
  const undone = await f.snapshot();
  assert.equal(find(undone, id), undefined);
  expectPosition(undone, a, a.x, a.y, null);
  expectPosition(undone, { ...b, w: 117 }, b.x, b.y, null);

  const redo = await f.apply(f.owner, { id: randomUUID(), draftScope, ...undo.data.receipt.inverse });
  assert.equal(redo.status, 200, JSON.stringify(redo.data));
  assert.deepEqual((await f.snapshot()).objects, created.objects);
});
