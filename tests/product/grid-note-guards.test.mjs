import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { newPlanner } from '../../server/planner.mjs';
import { nativeGridAreasFromObjects } from '../../server/board-native-grid-areas.mjs';
import { gridAreaLimit, layoutGridArea } from '../../server/grid-area-layout.mjs';
import { createGridAreaWrites, gridSettleLimit } from '../../server/grid-area-writes.mjs';
import { gridBoard, ids, place, sticky } from './grid-board-support.mjs';
import { connectBoard } from './support.mjs';

const gridState = grid => ({ x: grid.x, y: grid.y, w: grid.w, h: grid.h, text: grid.text, noteIds: grid.gridArea.noteIds });
const inGrid = (id, fields) => sticky(id, { frameParentId: 'grille', ...fields });

test('a note that would stretch a grid beyond the board limits is refused, and the grid can still be edited', { timeout: 12_000 }, async t => {
  const { owner, open, read, organize, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const author = await open(owner);
  const before = await read();
  for (const size of [{ w: 1e6 }, { h: 1e6 }, { w: 1e6, h: 1e6 }]) {
    const reply = await author.operate({ kind: 'create', object: inGrid('immense', size) });
    assert.equal(reply.code, 'grid_area_too_large');
  }
  const large = await author.operate({ kind: 'create', object: inGrid('grande', { w: 999_000, h: 999_000 }) });
  assert.equal(large.type, 'op', 'sous la limite, la grille s’étend');
  assert.equal((await author.operate({ kind: 'create', object: inGrid('haute', { h: 2000 }) })).code, 'grid_area_too_large');
  assert.equal((await author.operate({ kind: 'delete', objectId: 'grande' })).type, 'op');
  await expectOrder(ids(3));
  const wide = await organize(owner, { x: 300, y: 100, w: 470, text: 'Grille' }, ids(3));
  assert.equal(wide.status, 200, wide.data?.code);
  assert.equal((await read()).byId.has('immense'), false);
  assert.ok(before.revision < (await read()).revision);
});

test('a grid at the edge of the board refuses a new row but gives back its notes', { timeout: 12_000 }, async t => {
  const { owner, open, organize, expectOrder } = await gridBoard(t, ids(2).map(id => sticky(id)));
  const moved = await organize(owner, { x: 300, y: 1e8 - 120, w: 130, text: 'Grille' }, ['n1'], [{ id: 'n2', x: 0, y: 0, parentId: null }]);
  assert.equal(moved.status, 200, moved.data?.code);
  const author = await open(owner);
  assert.equal((await author.operate({ kind: 'create', object: inGrid('n3') })).code, 'grid_area_too_large');
  await expectOrder(['n1']);
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n1' })).type, 'op');
  await expectOrder([]);
});

test('no note lands beyond the board, even in a grid that has room for it', { timeout: 15_000 }, async t => {
  const { owner, open, read, organize, expectOrder, call, path } = await gridBoard(t, [sticky('n1')]);
  const author = await open(owner);
  const edge = { id: 'bord', type: 'frame', text: 'Bord', x: 1e8, y: 0, w: 300, h: 1000 };
  const before = await read();
  assert.equal((await author.batch([{ kind: 'create', object: edge, gridOrder: ['n2'] },
    { kind: 'create', object: sticky('n2', { frameParentId: 'bord' }) }])).code, 'grid_area_too_large');
  assert.equal((await author.operate({ kind: 'create', object: { ...edge, h: 80 }, gridOrder: [] })).code, 'grid_area_too_large');
  // Une grille portée par sa zone respecte la même borne qu’une grille déplacée seule.
  const moveBy = ({ byId }, dx) => ['grille', 'n1'].map(objectId => {
    const { x, y, frameParentId } = byId.get(objectId);
    return { kind: 'update', objectId, patch: { x: x + dx, y }, expectedFrameLayout: { x, y, parentId: frameParentId ?? null } };
  });
  const { x, y, w, h, text } = before.byId.get('grille');
  assert.equal((await author.batch(moveBy(before, 1e8 - x - w + 1))).code, 'invalid_request');
  assert.deepEqual((await read()).byId, before.byId);
  // Au ras du bord, elle reçoit encore un post-it, et le tableau se copie avec sa grille.
  assert.equal((await author.batch(moveBy(before, 1e8 - x - w))).type, 'op');
  assert.equal((await author.operate({ kind: 'create', object: inGrid('n2') })).type, 'op');
  await expectOrder(['n1', 'n2']);
  const copy = await call(owner, `${path}/duplicate`, 'POST', { name: 'Copie' });
  assert.equal(copy.status, 201, JSON.stringify(copy.data));
  const { objects } = (await call(owner, `/api/boards/${copy.data.board.id}`)).data;
  assert.equal(objects.find(object => object.text === text).gridArea?.noteIds.length, 2);
  assert.equal((await organize(owner, { x, y, w, text }, ['n2', 'n1'])).status, 200);
  assert.equal((await read()).byId.get('grille').h, h);
});

test('one command settles a bounded number of notes', () => {
  const needed = Math.floor(gridSettleLimit / (gridAreaLimit - 1)) + 1;
  const count = needed + 3;
  const objects = new Map();
  for (let index = 0; index < count; index += 1) {
    const noteIds = ids(gridAreaLimit).map(id => `${index}-${id}`);
    objects.set(`g${index}`, { id: `g${index}`, type: 'frame', x: 0, y: 0, w: 470, h: 80, gridArea: { version: 1, noteIds } });
    for (const id of noteIds) objects.set(id, sticky(id, { frameParentId: `g${index}` }));
  }
  const written = [];
  let read = 0;
  const writes = createGridAreaWrites({ readObject: (_, id) => objects.get(id), withPermits: (_, __, write) => write(), heldByUndo: () => false,
    holdsOthers: () => false, readMembers: (_, grid) => { read += 1; return [...objects.values()].filter(object => object.frameParentId === grid.id); } });
  const removeFirst = indexes => {
    const operations = indexes.map(index => ({ kind: 'delete', objectId: `${index}-n1` }));
    const changes = writes.observe('tableau', operations);
    return () => writes.settle('tableau', changes, update => written.push(update));
  };
  const all = Array.from({ length: count }, (_, index) => index);
  assert.throws(removeFirst(all), { code: 'invalid_request', message: /trop d’objets/u });
  assert.equal(written.length, 0, 'refusé avant la première écriture');
  assert.equal(read, needed, 'et sans ranger les grilles suivantes');
  removeFirst(all.slice(count - needed + 1))();
  assert.ok(written.length > gridAreaLimit && written.length <= gridSettleLimit);
});

test('the notes a grid moves count in the budget of the connection, and the author can retry', { timeout: 30_000 }, async t => {
  const all = ids(gridAreaLimit);
  const { owner, editor, open, expectOrder } = await gridBoard(t, all.map(id => sticky(id)));
  const [author, other] = [await open(owner), await open(editor)];
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const removed = [];
  let refused;
  for (const objectId of all) {
    const id = randomUUID();
    const reply = await author.operate({ kind: 'delete', objectId }, { id });
    if (reply.type !== 'op') { refused = { reply, objectId, id }; break; }
    removed.push(objectId);
  }
  assert.equal(refused?.reply.code, 'rate_limited');
  assert.ok(removed.length >= 5 && removed.length <= 8, `${removed.length} suppressions dans la même seconde`);
  await expectOrder(all.slice(removed.length));
  assert.equal((await author.operate({ kind: 'update', objectId: all.at(-1), patch: { text: 'Toujours possible' } })).type, 'op');
  assert.equal((await other.operate({ kind: 'delete', objectId: refused.objectId })).type, 'op', 'le budget est propre à chaque connexion');
  t.mock.timers.tick(1000);
  const next = all[removed.length + 1];
  assert.equal((await author.operate({ kind: 'delete', objectId: next })).type, 'op');
  await expectOrder(all.slice(removed.length + 2));
});

test('a grid moved by fractions is still duplicated and restored from a version, in the same order', { timeout: 15_000 }, async t => {
  const order = ids(12);
  const { owner, open, read, call, path, organize } = await gridBoard(t, order.map(id => sticky(id, { w: 91, h: 71 })));
  const author = await open(owner);
  // Un pas comme en donne un glissement à 110 %, répété jusqu’à ce que l’arrondi décale un post-it et change la hauteur calculée.
  let grid, notes, exact, height;
  for (let step = 1; step <= 40; step += 1) {
    const { byId } = await read();
    const [dx, dy] = [37 / 1.1, -53 / 1.1];
    const reply = await author.batch(['grille', ...order].map(objectId => {
      const { x, y, frameParentId } = byId.get(objectId);
      return { kind: 'update', objectId, patch: { x: x + dx, y: y + dy }, expectedFrameLayout: { x, y, parentId: frameParentId ?? null } };
    }));
    assert.notEqual(reply.type, 'batch-error', reply.code);
    const moved = await read();
    grid = moved.byId.get('grille');
    notes = order.map(id => moved.byId.get(id));
    const layout = layoutGridArea(grid, notes);
    height = layout.h;
    exact = layout.placements.every(({ x, y }, index) => notes[index].x === x && notes[index].y === y);
    if (!exact && height !== grid.h) break;
  }
  assert.equal(exact, false, 'le déplacement choisi doit produire un arrondi');
  assert.notEqual(height, grid.h, 'jusque dans la hauteur de la grille');

  const orderIn = async board => {
    const { data } = await call(owner, `/api/boards/${board.id}`);
    const copy = data.objects.find(object => object.gridArea);
    return copy.gridArea.noteIds.map(id => data.objects.find(object => object.id === id).text);
  };
  const expected = order.map(id => `Idée ${id}`);
  const copied = await call(owner, `${path}/duplicate`, 'POST', { name: 'Copie' });
  assert.equal(copied.status, 201, copied.data?.code);
  assert.deepEqual(await orderIn(copied.data.board), expected);
  const saved = await call(owner, `${path}/versions`, 'POST', { name: 'Avant' });
  assert.equal(saved.status, 201, saved.data?.code);
  const restored = await call(owner, `${path}/versions/${saved.data.version.id}`, 'POST', { name: 'Reprise' });
  assert.equal(restored.status, 201, restored.data?.code);
  assert.deepEqual(await orderIn(restored.data.board), expected);
  const rearranged = await organize(owner, { x: grid.x, y: grid.y, w: grid.w, text: grid.text }, [...order].reverse());
  assert.equal(rearranged.status, 200, rearranged.data?.code);
});

test('a grid only takes notes it can keep in every copy of the board', { timeout: 12_000 }, async t => {
  const { owner, open, expectOrder } = await gridBoard(t, ids(2).map(id => sticky(id)));
  const author = await open(owner);
  for (const fields of [{ fromId: 'n1' }, { toId: 'n1' }, { rotation: 10 }, { groupId: 'groupe' }, { type: 'frame', points: newPlanner({ x: 0, y: 0 }, randomUUID).zone.points }]) {
    const reply = await author.operate({ kind: 'create', object: inGrid('intrus', fields) });
    assert.equal(reply.code, 'grid_area_managed', JSON.stringify(fields));
  }
  await expectOrder(ids(2));
});

test('nobody replaces a note that someone else can still bring back by undoing', { timeout: 12_000 }, async t => {
  const { owner, editor, open, read, call, path, expectOrder } = await gridBoard(t, ids(1).map(id => sticky(id)));
  const scene = await read(owner);
  const grid = scene.byId.get('grille');
  const n1 = scene.byId.get('n1');
  const id = randomUUID();
  const apply = plan => call(owner, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope: scene.draftScope, ...plan });
  const { h, ...shape } = gridState(grid);
  const added = await apply({ observedRevision: scene.revision,
    areas: [{ id: 'grille', expected: gridState(grid), next: { ...shape, noteIds: ['n1', id] } }],
    notes: [{ id: 'n1', expected: { x: n1.x, y: n1.y, w: n1.w, h: n1.h, parentId: 'grille' } },
      { id, expected: null, create: { text: 'À moi', w: 90, h: 70, fill: '#fff3b0' } }] });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  const undone = await apply(added.data.receipt.inverse);
  assert.equal(undone.status, 200, JSON.stringify(undone.data));

  const other = await open(editor);
  const taken = await other.operate({ kind: 'create', object: inGrid(id, { text: 'À quelqu’un d’autre' }) });
  assert.equal(taken.code, 'grid_area_managed');
  // Ni par une grille qui prendrait son identifiant, posée seule ou depuis la bibliothèque.
  const thief = { id, type: 'frame', text: 'Autre', x: 5000, y: 0, w: 300, h: 80 };
  assert.equal((await other.operate({ kind: 'create', object: thief, gridOrder: [] })).code, 'grid_area_managed');
  const library = await call(editor, `${path}/scene-placements`, 'POST', { action: 'place', id: randomUUID(), draftScope: other.snapshot.draftScope,
    scene: { objects: [thief], textFormats: [], gridAreas: [{ objectId: id, noteIds: [] }] } });
  assert.equal(library.data.code, 'grid_area_managed', JSON.stringify(library.data));
  await expectOrder(['n1']);
  const redone = await apply(undone.data.receipt.inverse);
  assert.equal(redone.status, 200, JSON.stringify(redone.data));
  assert.equal((await read()).byId.get(id).text, 'À moi');
});

test('only a member who may write, with a current write scope, changes a grid', { timeout: 15_000 }, async t => {
  const { owner, editor, reader, open, read, call, path, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const [author, second, viewer] = [await open(owner), await open(editor), await open(reader)];
  const attempts = [{ kind: 'delete', objectId: 'n1' }, { kind: 'create', object: inGrid('n4'), gridPlace: place('n1', 1) }];
  const { revision } = await read();
  const refusals = async (live, draftScope = live.snapshot.draftScope) => {
    for (const body of attempts) {
      const op = { id: randomUUID(), ...body };
      live.send({ type: 'op', ...(draftScope && { draftScope }), op });
      const reply = await live.next(message => message.opId === op.id || message.op?.id === op.id || message.type === 'error');
      assert.notEqual(reply.type, 'op', JSON.stringify(reply));
      assert.ok(['forbidden', 'write_scope_changed', 'invalid_request'].includes(reply.code), JSON.stringify(reply));
    }
  };
  await refusals(viewer);
  await refusals(viewer, author.snapshot.draftScope);
  await refusals(second, randomUUID());
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: editor.email, role: 'commenter' })).status, 200);
  await second.next(message => message.type === 'role' || message.type === 'access' || message.role === 'commenter' || message.type === 'snapshot');
  await refusals(second);
  assert.equal((await read()).revision, revision, 'aucune écriture');
  await expectOrder(ids(3));
});

test('a request cannot be replayed with another place, and an unknown neighbour only falls back to the rank', { timeout: 12_000 }, async t => {
  const others = [sticky('ailleurs', { x: 2000, y: 2000 })];
  const { owner, open, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)), { others });
  const author = await open(owner);
  const id = randomUUID();
  const create = gridPlace => ({ kind: 'create', object: inGrid('n4'), gridPlace });
  assert.equal((await author.operate(create(place('n1', 1)), { id })).type, 'op');
  await expectOrder(['n1', 'n4', 'n2', 'n3']);
  author.send({ type: 'op', draftScope: author.snapshot.draftScope, op: { id, ...create(place('n3', 3)) } });
  assert.equal((await author.next(message => message.opId === id && message.code)).code, 'operation_id_conflict');
  await expectOrder(['n1', 'n4', 'n2', 'n3']);
  for (const after of ['ailleurs', 'inconnu', randomUUID()]) {
    assert.equal((await author.operate({ kind: 'delete', objectId: 'n4' })).type, 'op');
    assert.equal((await author.operate(create(place(after, 2)))).type, 'op');
    await expectOrder(['n1', 'n2', 'n4', 'n3']);
  }
});

test('a private preparation keeps its grid unchanged', { timeout: 12_000 }, async t => {
  const { owner, open, read, call, path, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const author = await open(owner);
  const opened = await call(owner, `${path}/frame-stages/grille`);
  assert.equal(opened.status, 200, opened.data?.code);
  const { draftScope } = await read(owner);
  const saved = await call(owner, `${path}/frame-stages/grille`, 'PUT', { draftScope, frameRevision: opened.data.frameRevision, expectedVersion: null,
    notes: ['En préparation'] });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal((await author.operate({ kind: 'delete', objectId: 'n1' })).code, 'frame_stage_protected');
  await expectOrder(ids(3));
});

test('a note recovered from the history lands beside its grid when it is full or locked', { timeout: 20_000 }, async t => {
  const all = ids(gridAreaLimit);
  const { owner, open, read, call, path, expectOrder } = await gridBoard(t, all.map(id => sticky(id)));
  const author = await open(owner);
  const deletion = await author.operate({ kind: 'delete', objectId: 'n5' });
  assert.equal((await author.operate({ kind: 'create', object: inGrid('n200') })).type, 'op');
  await recover(deletion, 'n5');
  await expectOrder([...all.filter(id => id !== 'n5'), 'n200']);
  const second = await author.operate({ kind: 'delete', objectId: 'n7' });
  assert.equal((await author.operate({ kind: 'update', objectId: 'grille', patch: { locked: true } })).type, 'op');
  await recover(second, 'n7');

  async function recover({ revision }, id) {
    const recovered = await call(owner, `${path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope: author.snapshot.draftScope });
    assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
    const { byId } = await read();
    const [note, grid] = [byId.get(id), byId.get('grille')];
    assert.equal(note.text, `Idée ${id}`);
    assert.equal(note.frameParentId, undefined);
    assert.ok(note.x >= grid.x + grid.w, 'à côté de la grille, pas sur un autre post-it');
  }
});

test('a note recovered beside a grid at the edge of the board stays within it', { timeout: 12_000 }, async t => {
  const { owner, open, read, organize, call, path } = await gridBoard(t, ids(2).map(id => sticky(id)));
  assert.equal((await organize(owner, { x: 1e8 - 500, y: 100, w: 490, text: 'Grille' }, ids(2))).status, 200);
  const author = await open(owner);
  const { revision } = await author.operate({ kind: 'delete', objectId: 'n2' });
  assert.equal((await author.operate({ kind: 'update', objectId: 'grille', patch: { locked: true } })).type, 'op');
  const recovered = await call(owner, `${path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope: author.snapshot.draftScope });
  assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
  const { byId } = await read();
  const { x, w } = byId.get('n2');
  assert.equal(x + w, 1e8);
  const copy = await call(owner, '/api/boards/import', 'POST', { name: 'Reprise', objects: [...byId.values()].map(({ gridArea, ...object }) => object) });
  assert.equal(copy.status, 201, 'un réimport sait encore le relire');
});

test('a text returns under the notes of an area that has become a grid, a turned note beside it', { timeout: 12_000 }, async t => {
  const zone = { id: 'zone', type: 'frame', text: 'Zone', x: 1500, y: 100, w: 400, h: 400 };
  const [note, text] = [sticky('note', { x: 1520, y: 120, frameParentId: zone.id }), { id: 'texte', type: 'text', text: 'Libre', x: 1520, y: 300, w: 120, h: 40, frameParentId: zone.id }];
  const leaning = sticky('penchee', { x: 1700, y: 300, rotation: 15, frameParentId: zone.id });
  const { owner, open, read, call, path } = await gridBoard(t, ids(2).map(id => sticky(id)), { others: [zone, note, text, leaning] });
  const author = await open(owner);
  const deletions = [await author.operate({ kind: 'delete', objectId: 'texte' }), await author.operate({ kind: 'delete', objectId: 'penchee' })];
  const scene = await read(owner);
  const frame = scene.byId.get('zone');
  const layout = ({ x, y, w, h, frameParentId, gridArea }, notes) => ({ x, y, w, h, parentId: frameParentId ?? null, noteIds: gridArea?.noteIds ?? null,
    notes: notes.map(({ id, x: left, y: top }) => ({ id, x: left, y: top })) });
  const current = [scene.byId.get('note')];
  const { w, h, placements } = layoutGridArea(frame, current);
  const turned = await call(owner, `${path}/area-layouts`, 'POST', { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
    areaId: 'zone', expected: layout(frame, current), next: { ...layout({ ...frame, w, h, gridArea: { noteIds: ['note'] } }, current), notes: placements } });
  assert.equal(turned.status, 200, JSON.stringify(turned.data));
  for (const { revision } of deletions) {
    const recovered = await call(owner, `${path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope: scene.draftScope });
    assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
  }
  const { byId } = await read();
  const [grid, back] = [byId.get('zone'), byId.get('texte')];
  assert.equal(byId.get('penchee').frameParentId, undefined);
  assert.ok(byId.get('penchee').x >= grid.x + grid.w);
  const settled = layoutGridArea(grid, [byId.get('note')], [back]);
  assert.deepEqual([back.frameParentId, back.x, back.y >= settled.below, grid.h], ['zone', 1520, true, settled.h]);
  assert.deepEqual(byId.get('zone').gridArea.noteIds, ['note']);
});

test('the moves a grid adds stay out of the board and object histories', { timeout: 12_000 }, async t => {
  const { owner, open, read, call, path } = await gridBoard(t, ids(60).map(id => sticky(id)));
  const author = await open(owner);
  assert.equal((await author.operate({ kind: 'update', objectId: 'n60', patch: { text: 'Avant' } })).type, 'op');
  const deletion = await author.operate({ kind: 'delete', objectId: 'n1' });
  const { data: { history } } = await call(owner, `${path}/history`);
  assert.equal(history[0].revision, deletion.revision, 'la suppression reste en tête');
  assert.equal(history[0].kind, 'delete');
  assert.equal(history[1].objectId, 'n60');
  const { revision, byId } = await read(owner);
  assert.ok(revision > deletion.revision + 50, 'le rangement a pourtant été écrit');
  assert.ok(byId.get('n60'));
  const { data: activity } = await call(owner, `${path}/object-history/n60?observedRevision=${revision}`);
  assert.equal(activity.history[0].revision, deletion.revision - 1, JSON.stringify(activity));
});

test('two formatted notes removed one after the other leave their grid, and both come back with their style', { timeout: 15_000 }, async t => {
  const { app, owner, read, call, path, expectOrder } = await gridBoard(t, ids(6).map(id => sticky(id)));
  const board = (await read(owner)).board.id;
  const live = connectBoard(app.url, board, owner.cookie,
    [['account', owner.id], ...['richText', 'richTextLists', 'richTextLinks', 'richCopy'].map(name => [name, '1'])]);
  await live.open;
  const { draftScope } = await live.next(message => message.type === 'snapshot');
  const bold = text => ({ version: 1, label: { basis: text, runs: [{ start: 0, end: 4, bold: true }] } });
  for (const id of ['n1', 'n2']) {
    const op = { id: randomUUID(), kind: 'update', objectId: id, observedRevision: (await read()).revision, expectedText: `Idée ${id}`, expectedTextFormat: null,
      patch: {}, textFormat: bold(`Idée ${id}`) };
    live.send({ type: 'op-rich-text', draftScope, op });
    const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(reply.type, 'op', JSON.stringify(reply));
  }
  // Les deux commandes décrivent la grille telle que l’auteur la voyait avant la première.
  const { byId, revision: observedRevision } = await read(owner);
  const removed = [];
  for (const id of ['n1', 'n2']) {
    const object = byId.get(id);
    const reply = await send('op-batch-remove-with-text-formats', { kind: 'delete', objectId: id },
      { expectedScene: { observedRevision, objects: [object], textFormats: [{ objectId: id, format: bold(`Idée ${id}`) }], requireRecovery: true } });
    removed.push({ object, revision: reply.revision });
  }
  await expectOrder(['n3', 'n4', 'n5', 'n6']);
  for (const { object, revision } of removed.reverse()) {
    await send('op-batch-restore-removed-with-text-formats', { kind: 'create', object, gridPlace: place(null, 0) },
      { textFormats: [{ objectId: object.id, format: bold(`Idée ${object.id}`) }], expectedDeletions: [{ objectId: object.id, revision }] });
  }
  await expectOrder(ids(6));
  const formats = async () => {
    const { data } = await call(owner, `${path}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1' });
    return Object.fromEntries(data.textFormats.map(({ objectId, format }) => [objectId, format]));
  };
  const styled = { n1: bold('Idée n1'), n2: bold('Idée n2') };
  assert.deepEqual(await formats(), styled);

  // Retrouvé par l’historique, il revient en fin de grille avec le même style.
  const { byId: current, revision: seen } = await read(owner);
  const { revision } = await send('op-batch-remove-with-text-formats', { kind: 'delete', objectId: 'n1' },
    { expectedScene: { observedRevision: seen, objects: [current.get('n1')], textFormats: [{ objectId: 'n1', format: styled.n1 }], requireRecovery: true } });
  assert.deepEqual(await formats(), { n2: styled.n2 });
  const recovered = await call(owner, `${path}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope });
  assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
  await expectOrder(['n2', 'n3', 'n4', 'n5', 'n6', 'n1']);
  assert.deepEqual(await formats(), styled);

  async function send(type, body, details) {
    const operation = { id: randomUUID(), ...body };
    live.send({ type, id: operation.id, draftScope, operations: [operation], ...details });
    const reply = await live.next(message => message.op?.id === operation.id || message.id === operation.id && message.type === 'batch-error');
    assert.equal(reply.type, 'op', JSON.stringify(reply));
    return reply;
  }
});

test('one unusual grid does not reread the whole board for each other grid', () => {
  const reads = count => {
    let total = 0;
    const counted = object => new Proxy(object, { get(target, key) { if (key === 'id') total += 1; return target[key]; } });
    const frame = (id, noteIds) => ({ id, type: 'frame', text: '', x: 0, y: 0, w: 200, h: 80, gridArea: { version: 1, noteIds } });
    const scene = [...ids(count).map(id => frame(id, [])), frame('anormale', ['a']), sticky('a', { frameParentId: 'anormale', fromId: 'b' })].map(counted);
    assert.equal(nativeGridAreasFromObjects(scene).length, count);
    return total;
  };
  assert.ok(reads(800) < 5 * reads(200), 'quatre fois plus de grilles, quatre fois plus de travail');
});

test('one unusual grid never prevents an owner from copying or restoring the whole board', { timeout: 15_000 }, async t => {
  const zone = { id: 'autre', type: 'frame', text: 'Autre', x: 2000, y: 0, w: 300, h: 300 };
  const { owner, editor, open, read, call, path } = await gridBoard(t, ids(3).map(id => sticky(id)), { others: [zone, sticky('seul', { x: 2020, y: 20 })] });
  const { draftScope, revision, byId } = await read(owner);
  const observed = ({ x, y, w, h }) => ({ x, y, w, h, parentId: null });
  const second = await call(owner, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: 'grille-saine', expected: null, next: { x: 2000, y: 500, w: 300, text: 'Saine', noteIds: ['seul'] } }],
    notes: [{ id: 'seul', expected: observed(byId.get('seul')) }] });
  assert.equal(second.status, 200, JSON.stringify(second.data));
  const other = await open(editor);
  assert.equal((await other.operate({ kind: 'update', objectId: 'n2', patch: { fromId: 'n1' } })).type, 'op');
  const saved = await call(owner, `${path}/versions`, 'POST', { name: 'Avant' });
  assert.equal(saved.status, 201, saved.data?.code);
  for (const copy of [await call(owner, `${path}/duplicate`, 'POST', { name: 'Copie' }),
    await call(owner, `${path}/versions/${saved.data.version.id}`, 'POST', { name: 'Reprise' })]) {
    assert.equal(copy.status, 201, JSON.stringify(copy.data));
    const { objects } = (await call(owner, `/api/boards/${copy.data.board.id}`)).data;
    const named = text => objects.find(object => object.text === text);
    assert.equal(named('Grille').gridArea, undefined, 'la grille anormale devient une zone libre');
    assert.deepEqual(ids(3).map(id => named(`Idée ${id}`).frameParentId), ids(3).map(() => named('Grille').id));
    assert.deepEqual(named('Saine').gridArea?.noteIds, [named('Idée seul').id]);
  }
});
