import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { settledGridOrder, settleGridArea } from '../../server/grid-area-settle.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const ids = count => Array.from({ length: count }, (_, index) => `n${index + 1}`);
const sticky = (id, fields = {}) => ({ id, type: 'sticky', text: `Idée ${id}`, x: 0, y: 0, w: 90, h: 70, fill: '#bde9e1', ...fields });
const place = (after, index) => ({ after, index });

async function board(t, notes, { w = 470, others = [] } = {}) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader] = await Promise.all(['Inès', 'Sacha', 'Maël'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-MonApp-Account': user.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Grille', objects: [...notes, ...others] });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const path = `/api/boards/${imported.data.board.id}`;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  const read = async (user = reader) => {
    const { data } = await call(user, path);
    return { ...data, byId: new Map(data.objects.map(object => [object.id, object])) };
  };
  const observed = object => ({ id: object.id, expected: { x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null } });
  async function organize(user, area, noteIds, outside = []) {
    const scene = await read(user);
    const grid = scene.byId.get('grille');
    const expected = grid ? { x: grid.x, y: grid.y, w: grid.w, h: grid.h, text: grid.text, noteIds: grid.gridArea.noteIds } : null;
    return call(user, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
      areas: [{ id: 'grille', expected, next: { ...area, noteIds } }],
      notes: [...noteIds.map(id => observed(scene.byId.get(id))), ...outside.map(({ id, ...position }) => ({ ...observed(scene.byId.get(id)), outside: position }))] });
  }
  const made = await organize(owner, { x: 300, y: 100, w, text: 'Grille' }, notes.map(note => note.id));
  assert.equal(made.status, 200, JSON.stringify(made.data));

  async function open(user) {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie, [['account', user.id]]);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    const applied = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'op') applied.push(message);
      if (message.type === 'ops') applied.push(...message.operations);
    });
    // Réponse à l’opération demandée, reçue par son auteur.
    async function operate(body, { id = randomUUID() } = {}) {
      const op = { id, ...body };
      live.send({ type: 'op', draftScope: snapshot.draftScope, op });
      const reply = await live.next(message => message.op?.id === id || message.opId === id);
      return { ...reply, op };
    }
    async function batch(bodies, type = 'op-batch-area') {
      const operations = bodies.map(body => ({ id: randomUUID(), ...body }));
      const command = { type, id: randomUUID(), draftScope: snapshot.draftScope, operations };
      live.send(command);
      const reply = await live.next(message => message.id === command.id && message.type === 'batch-error' || message.op?.id === operations.at(-1).id);
      return { ...reply, command };
    }
    return { ...live, snapshot, applied, operate, batch };
  }
  const scene = async () => {
    const { byId } = await read();
    const grid = byId.get('grille');
    return { grid, order: grid?.gridArea.noteIds, byId };
  };
  // La grille est exactement celle qu’on obtiendrait en rangeant ses post-it dans cet ordre.
  async function expectOrder(expected) {
    const { grid, order, byId } = await scene();
    assert.deepEqual(order, expected);
    const inside = [...byId.values()].filter(object => object.frameParentId === 'grille').map(object => object.id).sort();
    assert.deepEqual(inside, [...expected].sort());
    const { w, h, placements } = layoutGridArea(grid, expected.map(id => byId.get(id)));
    assert.deepEqual([grid.w, grid.h], [w, h]);
    assert.deepEqual(expected.map(id => ({ id, x: byId.get(id).x, y: byId.get(id).y })), placements);
  }
  return { app, owner, editor, reader, call, path, read, scene, open, organize, expectOrder };
}

test('a grid keeps the rank of its notes and gives a returned one its place back', () => {
  const order = ['a', 'b', 'c', 'd'];
  assert.deepEqual(settledGridOrder(order, ['d', 'a', 'c']), ['a', 'c', 'd']);
  assert.deepEqual(settledGridOrder(['a', 'c', 'd'], order, new Map([['b', place('a', 1)]])), order);
  assert.deepEqual(settledGridOrder(['b', 'c', 'd'], order, new Map([['a', place(null, 0)]])), order);
  assert.deepEqual(settledGridOrder(['a', 'b', 'c'], order, new Map([['d', place('c', 3)]])), order);
  assert.deepEqual(settledGridOrder(['c'], order, new Map([['d', place('c', 3)], ['b', place('a', 1)], ['a', place(null, 0)]])), order,
    'plusieurs post-it reviennent ensemble, quel que soit leur ordre dans le lot');
  assert.deepEqual(settledGridOrder(['c', 'a'], ['a', 'b', 'c'], new Map([['b', place('a', 1)]])), ['c', 'a', 'b'], 'le voisin prime sur le rang');
  assert.deepEqual(settledGridOrder(['c', 'd'], ['b', 'c', 'd'], new Map([['b', place('a', 1)]])), ['c', 'b', 'd'], 'sans voisin, le rang sert');
  assert.deepEqual(settledGridOrder([], ['b'], new Map([['b', place('a', 7)]])), ['b']);
  assert.deepEqual(settledGridOrder(['a'], ['a', 'x']), ['a', 'x'], 'sans place demandée, à la fin');
});

test('settling a grid that is already in order writes nothing', () => {
  const grid = { id: 'grille', x: 10, y: 20, w: 300, h: 80, gridArea: { version: 1, noteIds: ['a', 'b'] } };
  const notes = [sticky('a'), sticky('b')];
  const { w, h, placements } = layoutGridArea(grid, notes);
  const placed = notes.map((note, index) => ({ ...note, x: placements[index].x, y: placements[index].y }));
  assert.deepEqual(settleGridArea({ ...grid, w, h }, placed), { patch: undefined, moves: [] });
  const { patch, moves } = settleGridArea({ ...grid, w, h }, [placed[1]]);
  assert.deepEqual(patch, { w, h, gridArea: { version: 1, noteIds: ['b'] } });
  assert.deepEqual(moves, [{ id: 'b', x: placed[0].x, y: placed[0].y }]);
});

for (const count of [1, 2, 12, 60]) {
  test(`a note leaves a grid of ${count} and comes back to its place`, { timeout: 20_000 }, async t => {
    const all = ids(count);
    const { open, owner, reader, scene, expectOrder, read } = await board(t, all.map(id => sticky(id)));
    const [author, viewer] = [await open(owner), await open(reader)];
    assert.equal(author.snapshot.gridNoteEdits, true);
    const picks = [...new Set([0, Math.floor(count / 2), count - 1])].map(index => [all[index]]);
    if (count >= 12) picks.push([0, 3, 4, 7, count - 1].map(index => all[index]));
    for (const removed of picks) {
      const before = await scene();
      const deletions = removed.map(objectId => ({ kind: 'delete', objectId }));
      const reply = removed.length > 1 ? await author.batch(deletions) : await author.operate(deletions[0]);
      assert.equal(reply.code, undefined, reply.message);
      await expectOrder(all.filter(id => !removed.includes(id)));
      const back = removed.map(id => {
        const index = all.indexOf(id);
        return { kind: 'create', object: before.byId.get(id), gridPlace: place(all[index - 1] ?? null, index) };
      });
      const restored = back.length > 1 ? await author.batch(back) : await author.operate(back[0]);
      assert.equal(restored.code, undefined, restored.message);
      const after = await scene();
      assert.deepEqual(after.byId, before.byId, 'la grille et tous ses post-it sont comme avant');
    }
    // Chaque personne reçoit une suite de révisions sans trou, et la place demandée reste entre l’auteur et le serveur.
    const { revision } = await read();
    await viewer.next(message => message.revision === revision);
    assert.deepEqual(viewer.applied.map(entry => entry.revision),
      Array.from({ length: revision - viewer.snapshot.revision }, (_, index) => viewer.snapshot.revision + 1 + index));
    assert.equal(viewer.applied.some(({ op }) => Object.hasOwn(op, 'gridPlace')), false);
  });
}

test('the reorganisation reaches everyone in the same message as the deletion', { timeout: 12_000 }, async t => {
  const { open, owner, reader } = await board(t, ids(3).map(id => sticky(id)));
  const [author, viewer] = [await open(owner), await open(reader)];
  const frames = [];
  viewer.socket.on('message', raw => frames.push(JSON.parse(String(raw))));
  const removed = await author.operate({ kind: 'delete', objectId: 'n1' });
  assert.equal(removed.code, undefined);
  await viewer.next(message => message.op?.id === removed.op.id);
  const [message, ...rest] = frames.filter(frame => frame.type === 'ops' || frame.type === 'op');
  assert.deepEqual(rest, []);
  assert.deepEqual(message.operations.map(({ op }) => [op.kind, op.objectId]),
    [['delete', 'n1'], ['update', 'grille'], ['update', 'n2'], ['update', 'n3']]);
});

test('a repeated deletion or return is confirmed without moving the grid again', { timeout: 12_000 }, async t => {
  const { open, owner, read } = await board(t, ids(3).map(id => sticky(id)));
  const author = await open(owner);
  const note = (await read()).byId.get('n2');
  for (const body of [{ kind: 'delete', objectId: 'n2' }, { kind: 'create', object: note, gridPlace: place('n1', 1) }]) {
    const { op, revision } = await author.operate(body);
    const after = await read();
    const live = await open(owner);
    live.send({ type: 'op', draftScope: author.snapshot.draftScope, op });
    assert.equal((await live.next(message => message.type === 'ack' && message.opId === op.id)).revision, revision);
    assert.deepEqual(await read(), after);
    await live.close();
  }
  const both = await author.batch(['n1', 'n3'].map(objectId => ({ kind: 'delete', objectId })));
  assert.equal(both.code, undefined, both.message);
  const after = await read();
  const live = await open(owner);
  live.send(both.command);
  await live.next(message => message.type === 'ack' && message.opId === both.command.operations[1].id);
  assert.deepEqual(await read(), after);
});

test('a locked note stays, a locked neighbour follows the grid, and a locked grid keeps everything', { timeout: 12_000 }, async t => {
  const { open, owner, read, expectOrder } = await board(t, ids(4).map(id => sticky(id)));
  const author = await open(owner);
  const lock = (objectId, locked) => author.operate({ kind: 'update', objectId, patch: { locked } });
  assert.equal((await lock('n3', true)).code, undefined);
  const before = await read();
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n3' })).code, 'object_locked');
  assert.equal((await author.batch(['n1', 'n3'].map(objectId => ({ kind: 'delete', objectId })))).code, 'object_locked');
  assert.deepEqual(await read(), before);
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n1' })).code, undefined);
  await expectOrder(['n2', 'n3', 'n4']);
  assert.equal((await read()).byId.get('n3').locked, true);
  assert.equal((await lock('grille', true)).code, undefined);
  const held = await read();
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n2' })).code, 'object_locked');
  assert.equal((await author.operate({ kind: 'create', object: before.byId.get('n1'), gridPlace: place(null, 0) })).code, 'object_locked');
  assert.deepEqual(await read(), held);
});

test('two people change the same grid at once', { timeout: 12_000 }, async t => {
  const { open, owner, editor, scene, organize, expectOrder } = await board(t, ids(6).map(id => sticky(id)));
  const [author, other] = [await open(owner), await open(editor)];
  const start = await scene();
  const [first, second] = await Promise.all([author.operate({ kind: 'delete', objectId: 'n2' }), other.operate({ kind: 'delete', objectId: 'n3' })]);
  assert.deepEqual([first.code, second.code], [undefined, undefined]);
  await expectOrder(['n1', 'n4', 'n5', 'n6']);
  // L’une range la grille autrement avant que l’autre annule : le post-it revient après son voisin, où qu’il soit.
  const { x, y, w, text } = start.grid;
  assert.equal((await organize(editor, { x: x + 500, y, w, text }, ['n6', 'n5', 'n4', 'n1'])).status, 200);
  const back = (id, after, index) => ({ kind: 'create', object: start.byId.get(id), gridPlace: place(after, index) });
  assert.equal((await author.operate(back('n2', 'n1', 1))).code, undefined);
  await expectOrder(['n6', 'n5', 'n4', 'n1', 'n2']);
  assert.equal((await other.operate(back('n3', 'n2', 2))).code, undefined);
  await expectOrder(['n6', 'n5', 'n4', 'n1', 'n2', 'n3']);
  // Son voisin est parti entre-temps : le rang d’origine sert de repli.
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n5' })).code, undefined);
  assert.equal((await other.operate({ kind: 'delete', objectId: 'n6' })).code, undefined);
  assert.equal((await author.operate(back('n5', 'n6', 1))).code, undefined);
  await expectOrder(['n4', 'n5', 'n1', 'n2', 'n3']);
});

test('a deletion takes free objects and notes of two grids together', { timeout: 12_000 }, async t => {
  const { open, owner, read, call, path, expectOrder } = await board(t, ids(3).map(id => sticky(id)),
    { others: [sticky('b1', { x: -600 }), sticky('b2', { x: -480 }), { id: 'libre', type: 'text', text: 'Libre', x: -900, y: 0, w: 120, h: 40 }] });
  const start = await read(owner);
  const observed = id => {
    const { x, y, w, h } = start.byId.get(id);
    return { id, expected: { x, y, w, h, parentId: null } };
  };
  assert.equal((await call(owner, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope: start.draftScope, observedRevision: start.revision,
    areas: [{ id: 'autre', expected: null, next: { x: -700, y: 300, w: 300, text: 'Autre', noteIds: ['b1', 'b2'] } }],
    notes: ['b1', 'b2'].map(observed) })).status, 200);
  const author = await open(owner);
  const before = await read();
  const reply = await author.batch(['n1', 'b2', 'libre'].map(objectId => ({ kind: 'delete', objectId })));
  assert.equal(reply.code, undefined, reply.message);
  await expectOrder(['n2', 'n3']);
  const after = await read();
  assert.deepEqual(after.byId.get('autre').gridArea.noteIds, ['b1']);
  assert.equal(after.byId.has('libre'), false);
  const restored = await author.batch([{ kind: 'create', object: before.byId.get('n1'), gridPlace: place(null, 0) },
    { kind: 'create', object: before.byId.get('b2'), gridPlace: place('b1', 1) }, { kind: 'create', object: before.byId.get('libre') }]);
  assert.equal(restored.code, undefined, restored.message);
  assert.deepEqual((await read()).byId, before.byId);
});

test('a note deleted from a grid returns to it from the history, with its text format', { timeout: 12_000 }, async t => {
  const { open, owner, read, call, path, expectOrder } = await board(t, ids(3).map(id => sticky(id)));
  const [author, viewer] = [await open(owner), await open(owner)];
  const before = (await read()).byId.get('n1');
  const removed = await author.operate({ kind: 'delete', objectId: 'n1' });
  assert.equal(removed.code, undefined);
  await expectOrder(['n2', 'n3']);
  const restored = await call(owner, `${path}/history/${removed.revision}`, 'POST', { operationId: randomUUID(), draftScope: author.snapshot.draftScope });
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  // L’historique ne connaît pas l’ancien rang : le post-it revient à la fin, la grille reste en ordre.
  await expectOrder(['n2', 'n3', 'n1']);
  const { x, y, ...content } = (await read()).byId.get('n1');
  const { x: _x, y: _y, ...original } = before;
  assert.deepEqual(content, original);
  const { revision } = await read();
  await viewer.next(message => message.revision === revision);
  assert.deepEqual(viewer.applied.map(entry => entry.revision),
    Array.from({ length: revision - viewer.snapshot.revision }, (_, index) => viewer.snapshot.revision + 1 + index));
});

test('only a note may ask for a place, and only while it is created in an area', { timeout: 12_000 }, async t => {
  const { open, owner, read } = await board(t, ids(2).map(id => sticky(id)));
  const author = await open(owner);
  const before = await read();
  const inside = (id, fields) => ({ ...sticky(id, { frameParentId: 'grille' }), ...fields });
  const refused = [
    [{ kind: 'update', objectId: 'n1', patch: { text: 'Autre' }, gridPlace: place(null, 0) }, 'invalid_request'],
    [{ kind: 'create', object: sticky('libre'), gridPlace: place(null, 0) }, 'invalid_request'],
    ...[place('n1', -1), place('n1', 199), place('n1', 0.5), { after: 'n1' }, { ...place('n1', 1), rang: 1 }, 'n1', null]
      .map(gridPlace => [{ kind: 'create', object: inside('nouveau'), gridPlace }, 'invalid_request']),
    [{ kind: 'create', object: { id: 'forme', type: 'rect', x: 0, y: 0, w: 80, h: 80, frameParentId: 'grille' } }, 'grid_area_managed'],
    [{ kind: 'create', object: inside('groupe', { groupId: 'g' }) }, 'grid_area_managed'],
  ];
  for (const [body, code] of refused) {
    assert.equal((await author.operate(body)).code, code, JSON.stringify(body));
  }
  assert.deepEqual(await read(), before);
});

test('a grid never holds more notes than its limit', { timeout: 20_000 }, async t => {
  const { open, owner, read, expectOrder } = await board(t, ids(199).map(id => sticky(id)), { w: 2000 });
  const author = await open(owner);
  const before = await read();
  const extra = sticky('n200', { frameParentId: 'grille' });
  assert.equal((await author.operate({ kind: 'create', object: extra })).code, 'grid_area_full');
  assert.deepEqual(await read(), before);
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n100' })).code, undefined);
  assert.equal((await author.operate({ kind: 'create', object: { ...extra, id: 'n201' } })).code, undefined);
  await expectOrder([...ids(199).filter(id => id !== 'n100'), 'n201']);
});

test('no facilitator lock can freeze a grid through one of its notes', { timeout: 12_000 }, async t => {
  const { open, owner, call, path } = await board(t, ids(3).map(id => sticky(id)), { others: [sticky('libre', { x: 2000 })] });
  const { snapshot } = await open(owner);
  const lock = async (id, expectedGeneration) => call(owner, `${path}/object-lock/${id}`, 'PUT',
    { operationId: randomUUID(), draftScope: snapshot.draftScope, expectedGeneration, expectedToken: null, mode: 'facilitator' });
  const { data: { generation } } = await call(owner, `${path}/object-lock/libre`);
  assert.equal((await lock('libre', generation)).status, 200);
  assert.equal((await lock('n2', generation)).data.code, 'facilitator_lock_target_unavailable');
});

test('a grid note loses and recovers its comments and votes exactly like a free note', { timeout: 15_000 }, async t => {
  const { open, owner, call, path, read } = await board(t, ids(3).map(id => sticky(id)), { others: [sticky('libre', { x: 2000 })] });
  const author = await open(owner);
  for (const objectId of ['n2', 'libre']) {
    assert.equal((await call(owner, `${path}/comments`, 'POST', { text: `À revoir ${objectId}`, objectId })).status, 201);
  }
  const id = randomUUID();
  assert.equal((await call(owner, `${path}/voting`, 'POST', { action: 'start', id, name: 'Priorités', votes: 2, closers: 'owner', kinds: ['sticky'], objectIds: null })).status, 200);
  assert.equal((await call(owner, `${path}/voting`, 'POST', { action: 'vote', id, expectedVersion: 0, votes: ['n2', 'libre'] })).status, 200);
  const around = async () => {
    const [{ data: voting }, { data: snapshot }] = await Promise.all([call(owner, `${path}/voting`), call(owner, path)]);
    const about = objectId => ({
      votes: JSON.stringify(voting).split(`"${objectId}"`).length - 1,
      comments: (snapshot.comments ?? author.snapshot.comments ?? []).filter(comment => comment.objectId === objectId).length,
    });
    return { grid: about('n2'), free: about('libre') };
  };
  const start = await around();
  assert.ok(start.grid.votes > 0);
  assert.deepEqual(start.grid, start.free);
  const { byId } = await read();
  for (const objectId of ['n2', 'libre']) assert.equal((await author.operate({ kind: 'delete', objectId })).code, undefined);
  const removed = await around();
  assert.deepEqual(removed.grid, removed.free);
  assert.equal((await author.operate({ kind: 'create', object: byId.get('n2'), gridPlace: place('n1', 1) })).code, undefined);
  assert.equal((await author.operate({ kind: 'create', object: byId.get('libre') })).code, undefined);
  const returned = await around();
  assert.deepEqual(returned.grid, returned.free);
  assert.deepEqual((await read()).byId, byId);
});

test('a published grid note can still be deleted and restored during a private round', { timeout: 12_000 }, async t => {
  const { open, owner, editor, call, path, expectOrder, read } = await board(t, ids(3).map(id => sticky(id)));
  const round = await call(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  const author = await open(editor);
  const before = (await read()).byId.get('n2');
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n2' })).code, undefined);
  await expectOrder(['n1', 'n3']);
  assert.equal((await author.operate({ kind: 'create', object: before, gridPlace: place('n1', 1) })).code, undefined);
  await expectOrder(['n1', 'n2', 'n3']);
  // Un post-it neuf resterait privé hors d’une grille : il ne passe pas davantage par elle.
  const { code } = await author.operate({ kind: 'create', object: sticky('neuf', { frameParentId: 'grille' }) });
  assert.equal(code, (await author.operate({ kind: 'create', object: sticky('neuf') })).code);
  await expectOrder(['n1', 'n2', 'n3']);
});

test('a rearrangement prepared before someone else’s deletion is refused without touching the grid', { timeout: 12_000 }, async t => {
  const { open, owner, editor, call, path, read, organize, expectOrder } = await board(t, ids(5).map(id => sticky(id)));
  const author = await open(editor);
  const stale = await read(owner);
  const grid = stale.byId.get('grille');
  const observed = id => { const { x, y, w, h } = stale.byId.get(id); return { id, expected: { x, y, w, h, parentId: 'grille' } }; };
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n3' })).code, undefined);
  const order = ['n5', 'n1', 'n2', 'n3', 'n4'];
  const refused = await call(owner, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope: stale.draftScope, observedRevision: stale.revision,
    areas: [{ id: 'grille', expected: { x: grid.x, y: grid.y, w: grid.w, h: grid.h, text: grid.text, noteIds: grid.gridArea.noteIds },
      next: { x: grid.x, y: grid.y, w: grid.w, text: grid.text, noteIds: order } }], notes: order.map(observed) });
  assert.equal(refused.data.code, 'grid_area_changed');
  await expectOrder(['n1', 'n2', 'n4', 'n5']);
  assert.equal((await organize(owner, { x: grid.x, y: grid.y, w: grid.w, text: grid.text }, ['n5', 'n1', 'n2', 'n4'])).status, 200);
  await expectOrder(['n5', 'n1', 'n2', 'n4']);
});
