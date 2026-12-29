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
    cookie: user.cookie, method, body, headers: pin === null ? {} : { 'X-Canevif-Account': pin },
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

  async function open(user, capabilities = []) {
    const connection = connectBoard(app.url, id, user.cookie, [['account', user.id], ...capabilities]);
    await connection.open;
    const initial = await connection.next(message => message.type === 'snapshot');
    return { ...connection, initial };
  }

  return { owner, editor, reader, snapshot, open,
    apply: (user, body, pin = user.id) => call(user, path + '/grid-areas', 'POST', body, pin),
    workshop: body => call(owner, path + '/private-workshop', 'POST', body),
    comment: (user, body) => call(user, path + '/comments', 'POST', body),
    history: deleted => call(owner, path + '/history' + (deleted ? '?kind=deleted' : '')),
    restore: (revision, draftScope) => call(owner, `${path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope }),
    archive: version => request(app.url, path + '/native-archive', {
      cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id, ...(version && { 'X-Canevif-Native-Archive-Version': version }) },
    }),
    async readReimport(objects) {
      const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Disposition archivée', objects });
      assert.equal(imported.status, 201);
      const opened = await call(owner, '/api/boards/' + imported.data.board.id);
      assert.equal(opened.status, 200);
      return opened.data.objects;
    },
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

test('a post-it in a grid can change its outline without mutating the layout', async t => {
  const note = sticky('apparence', 30, 50, 90, 90);
  const f = await fixture(t, [note]);
  const id = 'grille-apparence';
  const initial = await f.snapshot(f.owner);
  assert.equal((await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, observedRevision: initial.revision,
    areas: [changeArea(initial, id, { x: 120, y: 140, w: 240, text: 'Grille', noteIds: [note.id] })],
    notes: [observeNote(initial, note.id)],
  })).status, 200);
  const owner = await f.open(f.owner);
  const live = owner.initial;
  const placed = find(live, note.id);
  const patch = { shape: 'ellipse', strokeWidth: 2 };
  const send = (scene, changes) => {
    const object = find(scene, note.id);
    const op = { id: randomUUID(), kind: 'update', objectId: note.id, patch: changes,
      expectedFrameLayout: { x: object.x, y: object.y, parentId: id, stickyAppearance: { observedRevision: scene.revision,
        w: object.w, h: object.h, shape: object.shape ?? 'rounded-rectangle', strokeWidth: object.strokeWidth ?? 1 },
      },
    };
    owner.send({ type: 'op', draftScope: live.draftScope, op });
    return op.id;
  };
  const change = send(live, patch);
  await owner.next(message => message.type === 'op' && message.op.id === change);
  const updated = await f.snapshot();
  assert.equal(updated.revision, live.revision + 1);
  assert.deepEqual(find(updated, id), find(live, id));
  assert.deepEqual(find(updated, note.id), { ...placed, ...patch });

  const resize = send(updated, { w: 112, h: 112 });
  assert.equal((await owner.next(message => message.type === 'error' && message.opId === resize)).code, 'grid_area_managed');
  assert.deepEqual(await f.snapshot(), updated);
  const archived = await f.archive('3');
  assert.equal(archived.status, 200);
  assert.deepEqual(archived.data.gridAreas, [{ objectId: id, noteIds: [note.id] }]);
  assert.deepEqual(find(archived.data, note.id), { ...placed, ...patch });
});

test('a sticky selection can change the silhouette and border of grid notes without resizing them', async t => {
  const inside = sticky('note-en-grille', 30, 50, 90, 90);
  const outside = sticky('note-libre', 450, 160, 138, 90);
  const f = await fixture(t, [inside, outside]);
  const id = 'grille-apparence-collective';
  const initial = await f.snapshot(f.owner);
  assert.equal((await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, observedRevision: initial.revision,
    areas: [changeArea(initial, id, { x: 120, y: 140, w: 240, text: 'Grille', noteIds: [inside.id] })],
    notes: [observeNote(initial, inside.id)],
  })).status, 200);
  const owner = await f.open(f.owner);
  const live = owner.initial;
  function command(scene, patches) {
    return { type: 'op-batch', id: randomUUID(), draftScope: live.draftScope, operations: [inside.id, outside.id].map((objectId, index) => {
      const object = find(scene, objectId);
      return { id: randomUUID(), kind: 'update', objectId, patch: patches[index], expectedFrameLayout: {
        x: object.x, y: object.y, parentId: object.frameParentId ?? null,
        stickyAppearance: { observedRevision: scene.revision, w: object.w, h: object.h,
          shape: object.shape ?? 'rounded-rectangle', strokeWidth: object.strokeWidth ?? 1 },
      } };
    }) };
  }
  const round = command(live, [{ shape: 'ellipse' }, { shape: 'ellipse', w: 90, h: 90 }]);
  owner.send(round);
  await owner.next(message => message.type === 'op' && message.op.id === round.operations[1].id);
  const rounded = await f.snapshot();
  assert.deepEqual(find(rounded, id), find(live, id));
  assert.deepEqual(find(rounded, inside.id), { ...find(live, inside.id), shape: 'ellipse' });
  assert.deepEqual(find(rounded, outside.id), { ...find(live, outside.id), shape: 'ellipse', w: 90, h: 90 });
  const border = command(rounded, [{ strokeWidth: 2 }, { strokeWidth: 2 }]);
  owner.send(border);
  await owner.next(message => message.type === 'op' && message.op.id === border.operations[1].id);
  const bordered = await f.snapshot();
  assert.deepEqual(find(bordered, id), find(live, id));
  assert.deepEqual(find(bordered, inside.id), { ...find(rounded, inside.id), strokeWidth: 2 });
  const forbidden = command(bordered, [{ w: 112, h: 112 }, { w: 112, h: 112 }]);
  forbidden.operations.reverse(); // The free note is written first, then the grid guard must roll back both.
  owner.send(forbidden);
  assert.equal((await owner.next(message => message.type === 'batch-error' && message.id === forbidden.id)).code, 'grid_area_managed');
  assert.deepEqual(await f.snapshot(), bordered);
});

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

test('native JSON v1 and v2 preserve grid geometry as a reimportable freeform frame', { timeout: 16_000 }, async t => {
  const notes = [sticky('a', 30, 50, 90, 65), sticky('b', 170, 55, 100, 82), sticky('c', 35, 185, 124, 48)];
  const f = await fixture(t, notes);
  const before = await f.snapshot(f.owner);
  const grid = 'layout';
  const reply = await f.apply(f.owner, { id: randomUUID(), draftScope: before.draftScope, observedRevision: before.revision,
    areas: [changeArea(before, grid, { x: 300, y: 100, w: 320, text: 'Notes classées', noteIds: notes.map(note => note.id) })],
    notes: notes.map(note => observeNote(before, note.id)) });
  assert.equal(reply.status, 200);
  const committed = await f.snapshot();
  const projected = committed.objects.map(({ gridArea, ...object }) => object);
  assert.deepEqual(find(committed, grid).gridArea.noteIds, notes.map(note => note.id));
  for (const version of [undefined, '2']) {
    const archive = await f.archive(version);
    assert.equal(archive.status, 200);
    assert.deepEqual(archive.data.objects, projected);
    assert.deepEqual(await f.readReimport(archive.data.objects), projected);
  }
  assert.deepEqual(await f.snapshot(), committed);
});

test('a transfer between two grid areas compacts the source and grows the target in one revision range', { timeout: 16_000 }, async t => {
  const a = sticky('a', 30, 50, 90, 65);
  const b = sticky('b', 170, 55, 100, 82);
  const c = sticky('c', 35, 185, 124, 48);
  const f = await fixture(t, [a, b, c]);
  const reader = await f.open(f.reader);
  const initial = await f.snapshot(f.owner);
  const submit = (snapshot, areas) => f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope,
    observedRevision: snapshot.revision, areas, notes: [a, b, c].map(note => observeNote(snapshot, note.id)) });
  const started = await submit(initial, [
    changeArea(initial, 'left', { x: 300, y: 120, w: 240, text: 'Départ', noteIds: [a.id, b.id] }),
    changeArea(initial, 'right', { x: 620, y: 120, w: 260, text: 'Destination', noteIds: [c.id] }),
  ]);
  assert.equal(started.status, 200);
  const before = await f.snapshot();
  assert.equal(find(before, 'left').h, 211);
  assert.equal(find(before, 'right').h, 88);

  const seen = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Le lecteur n’a pas reçu le transfert.')), 5000);
    reader.socket.on('message', raw => {
      const event = JSON.parse(String(raw));
      if (event.type !== 'ops' || event.operations[0]?.revision !== before.revision + 1) return;
      clearTimeout(timer);
      resolve(event.operations);
    });
  });
  const transfer = await submit(before, [
    changeArea(before, 'left', { noteIds: [a.id] }),
    changeArea(before, 'right', { noteIds: [c.id, b.id] }),
  ]);
  assert.equal(transfer.status, 200);
  const range = await seen;
  assert.deepEqual(new Set(range.map(({ op }) => op.objectId)), new Set(['left', 'right', b.id]));
  const after = await f.snapshot();
  assert.equal(find(after, 'left').h, 105);
  assert.equal(find(after, 'right').h, 194);
  expectPosition(after, b, 640, 212, 'right');
  const undone = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...transfer.data.receipt.inverse });
  assert.equal(undone.status, 200);
  assert.deepEqual((await f.snapshot()).objects, before.objects);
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

const gridId = 'layout-with-creation';
const newNoteStyle = { w: 140, h: 86, text: '', color: '#fbdd72' };

async function createGrid(f, noteIds) {
  const initial = await f.snapshot(f.owner);
  const reply = await f.apply(f.owner, {
    id: randomUUID(), draftScope: initial.draftScope, observedRevision: initial.revision,
    areas: [changeArea(initial, gridId, { x: 300, y: 100, w: 320, text: 'Post-it de la zone', noteIds })],
    notes: noteIds.map(id => observeNote(initial, id)),
  });
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  return f.snapshot(f.owner);
}

function addGridNote(snapshot, id, index = 0) {
  const before = find(snapshot, gridId).gridArea.noteIds;
  const noteIds = [...before];
  noteIds.splice(index, 0, id);
  return {
    id: randomUUID(), draftScope: snapshot.draftScope, observedRevision: snapshot.revision,
    areas: [changeArea(snapshot, gridId, { noteIds })],
    notes: [...before.map(member => observeNote(snapshot, member)), { id, expected: null, create: newNoteStyle }],
  };
}

async function liveEdit(client, operation, type = 'op') {
  const op = { id: randomUUID(), ...operation };
  client.send({ type, draftScope: client.initial.draftScope, op });
  const result = await client.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(result.type, 'op', JSON.stringify(result));
  return result;
}

test('a new grid note whose link was added then removed can still be undone and redone', { timeout: 16_000 }, async t => {
  const existing = sticky('first', 10, 10, 90, 65);
  const f = await fixture(t, [existing]);
  const initial = await createGrid(f, [existing.id]);
  const owner = await f.open(f.owner, [['richText', '1']]);
  const id = randomUUID();
  const { data: { receipt } } = await f.apply(f.owner, addGridNote(initial, id));
  for (const patch of [{ linkUrl: 'https://exemple.test/' }, { linkUrl: null }, { layer: 0.5 }]) await liveEdit(owner, { kind: 'update', objectId: id, patch });
  const undone = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...receipt.inverse });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  assert.equal(find(await f.snapshot(), id), undefined);
  const redone = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...undone.data.receipt.inverse });
  assert.equal(redone.status, 200, JSON.stringify(redone.data));
  assert.equal(find(await f.snapshot(), id).layer, 0.5);
});

test('a new grid note publishes in one durable range and can be recreated after undoing its rich text', { timeout: 16_000 }, async t => {
  const existing = sticky('first', 10, 10, 90, 65);
  const f = await fixture(t, [existing]);
  const initial = await createGrid(f, [existing.id]);
  const reader = await f.open(f.reader);
  const modernOwner = await f.open(f.owner, [['richText', '1']]);
  assert.equal(initial.gridAreaNoteCreation, true);
  assert.equal(reader.initial.gridAreaNoteCreation, true);
  assert.equal(reader.initial.draftScope, undefined);
  const groups = [];
  reader.socket.on('message', raw => {
    const event = JSON.parse(String(raw));
    if (event.type === 'ops') groups.push(event);
  });

  const id = randomUUID();
  const plan = addGridNote(initial, id);
  const granted = await f.apply(f.owner, plan);
  assert.equal(granted.status, 200, JSON.stringify(granted.data));
  const { receipt } = granted.data;
  const { createdRevision } = receipt.noteChange;
  assert.deepEqual(receipt.noteChange, { kind: 'create', id, createdRevision });
  assert.equal(receipt.firstRevision, initial.revision + 1);
  assert.equal(receipt.lastRevision, initial.revision + 3);
  assert.equal((await reader.next(event => event.type === 'op' && event.op.object?.id === id)).revision, createdRevision);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].operations.length, 3);
  assert.deepEqual(groups[0].operations.map(({ op }) => op.object?.id ?? op.objectId), [gridId, existing.id, id]);
  assert.equal(groups[0].receipt, undefined);
  assert.equal(groups[0].operations.some(({ op }) => 'expectedFrameLayout' in op || op.id === plan.id), false);

  const committed = await f.snapshot();
  assert.equal(committed.revision, receipt.lastRevision);
  expectArea(committed, gridId, { x: 300, y: 100, w: 320, h: 215, text: 'Post-it de la zone' }, [id, existing.id]);
  expectPosition(committed, { id, type: 'sticky', ...newNoteStyle }, 320, 120, gridId);
  expectPosition(committed, existing, 320, 230, gridId);

  const inverse = () => ({ id: randomUUID(), draftScope: initial.draftScope, ...receipt.inverse });
  const text = 'Un texte collaboratif';
  const format = { version: 1, label: { basis: text, runs: [{ start: 0, end: 2, bold: true }] } };
  const edited = await liveEdit(modernOwner, { kind: 'update', objectId: id, observedRevision: committed.revision,
    expectedText: '', expectedTextFormat: null, patch: { text }, textFormat: format }, 'op-rich-text');
  const withText = await f.snapshot();
  assert.equal(find(withText, id).text, text);
  const refuse = await f.apply(f.owner, inverse());
  assert.equal(refuse.status, 409);
  assert.equal(refuse.data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(), withText);

  await liveEdit(modernOwner, { kind: 'update', objectId: id, observedRevision: edited.revision,
    expectedText: text, expectedTextFormat: format, patch: { text: '' }, textFormat: null }, 'op-rich-text');
  const undoPlan = inverse();
  const undoReply = await f.apply(f.owner, undoPlan);
  assert.equal(undoReply.status, 200, JSON.stringify(undoReply.data));
  assert.deepEqual(undoReply.data.receipt.noteChange, { kind: 'delete', id, createdRevision });
  const deleted = await reader.next(event => event.type === 'op' && event.op.kind === 'delete' && event.op.objectId === id);
  assert.deepEqual(deleted.op, { id: deleted.op.id, kind: 'delete', objectId: id });
  const chronology = (await f.history(false)).data.history.find(({ revision }) => revision === deleted.revision);
  assert.equal(chronology?.objectId, id);
  assert.equal(chronology.restorable, undefined);
  assert.equal((await f.history(true)).data.history.some(({ revision }) => revision === deleted.revision), false);
  const undone = await f.snapshot();
  assert.deepEqual(undone.objects, initial.objects);

  await f.restart();
  assert.deepEqual(await f.apply(f.owner, plan), granted);
  assert.deepEqual(await f.apply(f.owner, undoPlan), undoReply);
  const different = structuredClone(plan);
  different.notes.find(note => note.id === id).create.text = 'Contenu différent';
  const conflicting = await f.apply(f.owner, different);
  assert.equal(conflicting.status, 409);
  assert.equal(conflicting.data.code, 'operation_id_conflict');
  assert.deepEqual(await f.snapshot(), undone);
  const redo = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...undoReply.data.receipt.inverse });
  assert.equal(redo.status, 200, JSON.stringify(redo.data));
  assert.equal(redo.data.receipt.noteChange.id, id);
  assert.equal(redo.data.receipt.noteChange.kind, 'create');
  assert.ok(redo.data.receipt.noteChange.createdRevision > createdRevision);
  assert.deepEqual((await f.snapshot()).objects, committed.objects);
  const obsolete = await f.apply(f.owner, inverse());
  assert.equal(obsolete.status, 409);
  assert.equal(obsolete.data.code, 'grid_area_changed');
  assert.equal((await f.snapshot()).revision, redo.data.receipt.lastRevision);

  const secondUndo = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...redo.data.receipt.inverse });
  assert.equal(secondUndo.status, 200);
  const twiceUndone = await f.snapshot();
  const staleRecovery = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...undoReply.data.receipt.inverse });
  assert.equal(staleRecovery.status, 409);
  assert.equal(staleRecovery.data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(), twiceUndone);
  const currentRecovery = await f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...secondUndo.data.receipt.inverse });
  assert.equal(currentRecovery.status, 200);
  assert.deepEqual((await f.snapshot()).objects, committed.objects);
});

test('direct grid creation rejects stale state and access changes, and its inverse preserves attached comments', { timeout: 16_000 }, async t => {
  const f = await fixture(t, []);
  const initial = await createGrid(f, []);
  const editor = await f.open(f.editor);
  const id = randomUUID();
  const creation = addGridNote(initial, id);
  const malformed = structuredClone(creation);
  malformed.notes[0].create.x = 50;
  assert.equal((await f.apply(f.owner, malformed)).status, 400);
  assert.equal((await f.apply(f.reader, creation)).status, 403);
  assert.deepEqual(await f.snapshot(f.owner), initial);

  const opened = await f.workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const suspended = await f.apply(f.owner, creation);
  assert.equal(suspended.status, 409);
  assert.equal(suspended.data.code, 'grid_area_context_unavailable');
  assert.equal((await f.snapshot()).revision, initial.revision);
  const closed = await f.workshop({ action: 'close', roundId: opened.data.round.id });
  assert.equal(closed.status, 200);

  await liveEdit(editor, { kind: 'update', objectId: gridId, patch: { locked: true } });
  const locked = await f.snapshot();
  assert.equal((await f.apply(f.owner, creation)).data.code, 'object_locked');
  assert.deepEqual(await f.snapshot(), locked);
  await liveEdit(editor, { kind: 'update', objectId: gridId, patch: { locked: false, text: 'Titre distant' } });
  const moved = await f.snapshot(f.owner);
  assert.equal((await f.apply(f.owner, creation)).data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(f.owner), moved);
  const fresh = await f.apply(f.owner, addGridNote(moved, id));
  assert.equal(fresh.status, 200, JSON.stringify(fresh.data));
  const valid = await f.snapshot();
  const operation = { id: randomUUID(), draftScope: moved.draftScope, ...fresh.data.receipt.inverse };
  const foreign = { ...operation, draftScope: editor.initial.draftScope };
  assert.equal((await f.apply(f.editor, foreign)).data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(), valid);

  const comment = await f.comment(f.editor, { text: 'Commentaire conservé', objectId: id });
  assert.equal(comment.status, 201);
  const refused = await f.apply(f.owner, operation);
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'grid_area_changed');
  assert.deepEqual((await f.snapshot()).objects, valid.objects);
});

test('a full grid rejects a 200th note without modifying the existing order', { timeout: 16_000 }, async t => {
  const notes = Array.from({ length: 199 }, (_, index) => sticky(`item-${index}`, index, 0, 40, 40));
  const f = await fixture(t, notes);
  const full = await createGrid(f, notes.map(({ id }) => id));
  const id = randomUUID();
  const overflow = await f.apply(f.owner, addGridNote(full, id));
  assert.equal(overflow.status, 400);
  assert.deepEqual(await f.snapshot(f.owner), full);
});

test('redo of a grid layout can pin its recreated note without rebasing any other incarnation', { timeout: 16_000 }, async t => {
  const other = sticky('already-here', 0, 0, 90, 65);
  const f = await fixture(t, [other]);
  const initial = await createGrid(f, [other.id]);
  const id = randomUUID();
  const submit = plan => f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...plan });
  const committed = await f.apply(f.owner, addGridNote(initial, id));
  assert.equal(committed.status, 200);
  const afterAdd = await f.snapshot(f.owner);
  const layout = { observedRevision: afterAdd.revision, areas: [changeArea(afterAdd, gridId, { w: 400 })],
    notes: [observeNote(afterAdd, id), observeNote(afterAdd, other.id)] };
  const changed = await submit(layout);
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  const revertedLayout = await submit(changed.data.receipt.inverse);
  assert.equal(revertedLayout.status, 200);
  const revertedCreation = await submit(committed.data.receipt.inverse);
  assert.equal(revertedCreation.status, 200);
  const recreated = await submit(revertedCreation.data.receipt.inverse);
  assert.equal(recreated.status, 200);
  const afterRedo = await f.snapshot(f.owner);
  assert.deepEqual(afterRedo.objects, afterAdd.objects);

  const exact = structuredClone(revertedLayout.data.receipt.inverse);
  const rejected = await submit(exact);
  assert.equal(rejected.status, 409);
  assert.equal(rejected.data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(f.owner), afterRedo);
  const target = exact.notes.find(note => note.id === id);
  target.expectedCreatedRevision = recreated.data.receipt.noteChange.createdRevision;
  const allowed = await submit(exact);
  assert.equal(allowed.status, 200, JSON.stringify(allowed.data));
  assert.equal(find(await f.snapshot(), gridId).w, 400);
  assert.equal((await submit(allowed.data.receipt.inverse)).status, 200);

  const beforeReplacement = await f.snapshot(f.owner);
  const { x, y } = find(beforeReplacement, other.id);
  const detached = await submit({ observedRevision: beforeReplacement.revision,
    areas: [changeArea(beforeReplacement, gridId, { noteIds: [id] })],
    notes: [observeNote(beforeReplacement, id), observeNote(beforeReplacement, other.id, { x, y, parentId: null })] });
  assert.equal(detached.status, 200);
  const editor = await f.open(f.editor);
  await liveEdit(editor, { kind: 'delete', objectId: other.id });
  await liveEdit(editor, { kind: 'create', object: { ...other, x, y } });
  const replaced = await f.snapshot(f.owner);
  const attached = await submit({ observedRevision: replaced.revision,
    areas: [changeArea(replaced, gridId, { noteIds: [id, other.id] })],
    notes: [observeNote(replaced, id), observeNote(replaced, other.id)] });
  assert.equal(attached.status, 200);
  const sameGeometry = await f.snapshot(f.owner);
  for (const object of afterRedo.objects) assert.deepEqual(find(sameGeometry, object.id), object);
  const unaffectedGuard = await submit(exact);
  assert.equal(unaffectedGuard.status, 409);
  assert.equal(unaffectedGuard.data.code, 'grid_area_changed');
  assert.deepEqual(await f.snapshot(f.owner), sameGeometry);
});

test('only the grid redo can restore a compensated note, even after removing its grid', { timeout: 16_000 }, async t => {
  const ordinary = sticky('standalone', 30, 50, 90, 65);
  const f = await fixture(t, [ordinary]);
  const initial = await createGrid(f, []);
  const id = randomUUID();
  const submit = plan => f.apply(f.owner, { id: randomUUID(), draftScope: initial.draftScope, ...plan });
  const creation = await f.apply(f.owner, addGridNote(initial, id));
  assert.equal(creation.status, 200);
  const undo = await submit(creation.data.receipt.inverse);
  assert.equal(undo.status, 200);
  const deletionRevision = undo.data.receipt.inverse.notes.find(note => note.id === id).deletedRevision;
  const beforeGridRemoval = await f.snapshot();
  assert.equal((await submit({ observedRevision: beforeGridRemoval.revision,
    areas: [changeArea(beforeGridRemoval, gridId, null)], notes: [] })).status, 200);
  const owner = await f.open(f.owner);
  const deletedOrdinary = await liveEdit(owner, { kind: 'delete', objectId: ordinary.id });
  const withoutGrid = await f.snapshot();
  assert.equal(find(withoutGrid, gridId), undefined);
  assert.equal(find(withoutGrid, id), undefined);

  const trash = await f.history(true);
  assert.equal(trash.status, 200);
  assert.equal(trash.data.history.some(entry => entry.revision === deletionRevision), false);
  assert.equal(trash.data.history.find(entry => entry.revision === deletedOrdinary.revision)?.restorable, true);
  const refused = await f.restore(deletionRevision, initial.draftScope);
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'grid_area_managed');
  assert.deepEqual(await f.snapshot(), withoutGrid);

  const restored = await f.restore(deletedOrdinary.revision, initial.draftScope);
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  const after = await f.snapshot();
  assert.equal(after.revision, withoutGrid.revision + 1);
  assert.deepEqual(find(after, ordinary.id), ordinary);
  assert.equal(find(after, id), undefined);
});
