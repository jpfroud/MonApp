import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { newPlanner } from '../../server/planner.mjs';
import { gridBoard, ids, place, sticky } from './grid-board-support.mjs';

const remove = objectId => ({ kind: 'delete', objectId });
/** Rattachement d’un post-it à une autre zone, sans le déplacer. */
const attach = ({ id, x, y, frameParentId = null }, parentId) => ({ kind: 'update', objectId: id, patch: { frameParentId: parentId },
  expectedFrameLayout: { x, y, parentId: frameParentId } });
/** Une grille revient sans son repère, avec l’ordre de ses post-it. */
const bringBack = ({ gridArea, ...object }) => ({ kind: 'create', object, ...(gridArea && { gridOrder: gridArea.noteIds }) });
const zone = { id: 'zone', type: 'frame', text: 'Autour', x: -600, y: -600, w: 2400, h: 2400 };

for (const count of [1, 12, 199]) {
  test(`a grid of ${count} leaves with its notes and comes back whole`, { timeout: 20_000 }, async t => {
    const { open, owner, read, expectOrder } = await gridBoard(t, ids(count).map(id => sticky(id)));
    const [author, viewer] = [await open(owner), await open(owner)];
    assert.equal(author.snapshot.gridAreaRemovals, true);
    assert.equal((await author.operate({ kind: 'update', objectId: 'grille', patch: { fill: '#fde8c8' } })).code, undefined);
    const before = await read();
    const reply = await author.batch([...ids(count), 'grille'].map(remove));
    assert.equal(reply.code, undefined, reply.message);
    assert.equal((await read()).objects.length, 0);
    const restored = await author.batch([before.byId.get('grille'), ...ids(count).map(id => before.byId.get(id))].map(bringBack));
    assert.equal(restored.code, undefined, restored.message);
    assert.deepEqual((await read()).byId, before.byId);
    await expectOrder(ids(count));
    // Chaque page reçoit une grille, sans la consigne de rangement qui l’accompagnait.
    const { revision } = await read();
    await viewer.next(message => message.revision === revision);
    const returned = viewer.applied.find(({ op }) => op.kind === 'create' && op.object.id === 'grille').op;
    assert.deepEqual(returned.object.gridArea, { version: 1, noteIds: ids(count) });
    assert.equal(Object.hasOwn(returned, 'gridOrder'), false);
  });
}

test('an empty grid leaves and comes back alone', { timeout: 12_000 }, async t => {
  const { open, owner, read } = await gridBoard(t, [sticky('n1')]);
  const author = await open(owner);
  assert.equal((await author.operate(remove('n1'))).code, undefined);
  const before = await read();
  assert.deepEqual(before.byId.get('grille').gridArea.noteIds, []);
  assert.equal((await author.operate(remove('grille'))).code, undefined);
  assert.equal((await read()).objects.length, 0);
  assert.equal((await author.operate(bringBack(before.byId.get('grille')))).code, undefined);
  assert.deepEqual((await read()).byId, before.byId);
});

test('a grid removed alone leaves its notes in place, then takes them back', { timeout: 12_000 }, async t => {
  const { open, owner, read, expectOrder } = await gridBoard(t, ids(5).map(id => sticky(id)), { others: [zone] });
  const author = await open(owner);
  const before = await read();
  for (const parentId of [null, 'zone']) {
    const reply = await author.batch([...ids(5).map(id => attach(before.byId.get(id), parentId)), remove('grille')]);
    assert.equal(reply.code, undefined, reply.message);
    const alone = await read();
    assert.equal(alone.byId.has('grille'), false);
    for (const id of ids(5)) {
      const { frameParentId, ...note } = alone.byId.get(id);
      const { frameParentId: _grid, ...original } = before.byId.get(id);
      assert.deepEqual([frameParentId ?? null, note], [parentId, original]);
    }
    const restored = await author.batch([bringBack(before.byId.get('grille')), ...ids(5).map(id => attach(alone.byId.get(id), 'grille'))]);
    assert.equal(restored.code, undefined, restored.message);
    assert.deepEqual((await read()).byId, before.byId);
    await expectOrder(ids(5));
  }
});

test('an area leaves with the grid laid in it and its other objects', { timeout: 12_000 }, async t => {
  const { open, owner, read } = await gridBoard(t, ids(3).map(id => sticky(id)),
    { others: [zone, sticky('dedans', { x: -500, y: -500, frameParentId: 'zone' })] });
  const author = await open(owner);
  const before = await read();
  const reply = await author.batch(['dedans', ...ids(3), 'grille', 'zone'].map(remove));
  assert.equal(reply.code, undefined, reply.message);
  assert.equal((await read()).objects.length, 0);
  const restored = await author.batch(['zone', 'grille', ...ids(3), 'dedans'].map(id => bringBack(before.byId.get(id))));
  assert.equal(restored.code, undefined, restored.message);
  assert.deepEqual((await read()).byId, before.byId);
});

test('a note added meanwhile keeps the grid, whatever becomes of the others', { timeout: 12_000 }, async t => {
  const { open, owner, editor, read, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const [author, colleague] = [await open(owner), await open(editor)];
  const before = await read();
  assert.equal((await colleague.operate({ kind: 'create', object: sticky('neuf', { frameParentId: 'grille' }) })).code, undefined);
  assert.equal((await author.batch([...ids(3), 'grille'].map(remove))).code, 'frame_has_children');
  assert.equal((await author.batch([...ids(3).map(id => attach(before.byId.get(id), null)), remove('grille')])).code, 'frame_has_children');
  assert.equal((await author.operate(remove('grille'))).code, 'frame_has_children');
  await expectOrder([...ids(3), 'neuf']);
});

test('a returning grid keeps only the notes that come back with it', { timeout: 12_000 }, async t => {
  const { open, owner, editor, read, expectOrder } = await gridBoard(t, ids(5).map(id => sticky(id)));
  const [author, colleague] = [await open(owner), await open(editor)];
  const before = await read();
  assert.equal((await author.batch([...ids(5).map(id => attach(before.byId.get(id), null)), remove('grille')])).code, undefined);
  assert.equal((await colleague.operate(remove('n2'))).code, undefined);
  const loose = await read();
  const restored = await author.batch([bringBack(before.byId.get('grille')), ...['n5', 'n1', 'n3', 'n4'].map(id => attach(loose.byId.get(id), 'grille'))]);
  assert.equal(restored.code, undefined, restored.message);
  await expectOrder(['n1', 'n3', 'n4', 'n5']);
  // Revenu plus tard, le deuxième reprend sa place.
  assert.equal((await author.operate({ kind: 'create', object: before.byId.get('n2'), gridPlace: place('n1', 1) })).code, undefined);
  await expectOrder(ids(5));
});

test('a locked grid or a locked note stops the removal', { timeout: 12_000 }, async t => {
  const { open, owner, read, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const author = await open(owner);
  for (const objectId of ['grille', 'n2']) {
    assert.equal((await author.operate({ kind: 'update', objectId, patch: { locked: true } })).code, undefined);
    const { byId } = await read();
    assert.equal((await author.batch([...ids(3), 'grille'].map(remove))).code, 'object_locked');
    assert.equal((await author.batch([...ids(3).map(id => attach(byId.get(id), null)), remove('grille')])).code, 'object_locked');
    if (objectId === 'grille') assert.equal((await author.operate(remove('grille'))).code, 'object_locked');
    assert.equal((await author.operate({ kind: 'update', objectId, patch: { locked: false } })).code, undefined);
  }
  await expectOrder(ids(3));
});

test('a leaving note never slips into another grid, and no other note enters a returning one', { timeout: 12_000 }, async t => {
  const { open, owner, read, call, path, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)),
    { others: [sticky('b1', { x: -600 }), { id: 'petite', type: 'frame', text: 'Libre', x: -900, y: 0, w: 120, h: 40, points: newPlanner({ x: 0, y: 0 }, randomUUID).zone.points }] });
  const { draftScope, revision, byId } = await read(owner);
  const { x, y, w, h } = byId.get('b1');
  assert.equal((await call(owner, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: 'autre', expected: null, next: { x: -700, y: 300, w: 300, text: 'Autre', noteIds: ['b1'] } }],
    notes: [{ id: 'b1', expected: { x, y, w, h, parentId: null } }] })).status, 200);
  const author = await open(owner);
  const before = await read();
  const leaving = parent => [...ids(3).map(id => attach(before.byId.get(id), id === 'n2' ? parent : null)), remove('grille')];
  assert.equal((await author.batch(leaving('autre'))).code, 'grid_area_managed');
  await expectOrder(ids(3));
  assert.equal((await author.batch(leaving(null))).code, undefined);
  const loose = await read();
  const back = bringBack(before.byId.get('grille'));
  assert.equal((await author.batch([back, attach(loose.byId.get('petite'), 'grille')])).code, 'grid_area_managed');
  // Un post-it d’une autre grille ne la quitte pas non plus par ce détour.
  assert.equal((await author.batch([back, attach(loose.byId.get('b1'), 'grille')])).code, 'grid_area_managed');
  assert.equal((await author.batch([back, attach({ id: 'absent', x: 0, y: 0 }, 'grille')])).code, 'object_not_found');
  // Ni un post-it que le même geste rendrait impossible à ranger.
  const flat = attach(loose.byId.get('n1'), 'grille');
  assert.equal((await author.batch([back, { ...flat, patch: { ...flat.patch, w: 0 } }])).code, 'grid_area_managed');
  assert.deepEqual((await read()).byId, loose.byId);
});

test('only a free area may come back as a grid, with distinct notes and within the limit', { timeout: 12_000 }, async t => {
  const { open, owner, read } = await gridBoard(t, ids(2).map(id => sticky(id)));
  const author = await open(owner);
  const area = { id: 'nouvelle', type: 'frame', x: 2000, y: 0, w: 300, h: 200 };
  for (const body of [{ kind: 'create', object: sticky('p1'), gridOrder: [] },
    { kind: 'create', object: { ...area, frameParentId: 'grille' }, gridOrder: [] },
    { kind: 'create', object: area, gridOrder: ['n1', 'n1'] },
    { kind: 'create', object: area, gridOrder: ids(200) },
    { kind: 'create', object: area, gridOrder: 'n1' },
    { kind: 'create', object: { ...area, gridArea: { version: 1, noteIds: [] } } },
    { ...remove('n1'), gridOrder: [] },
    { kind: 'update', objectId: 'n1', patch: { text: 'x' }, gridOrder: [] }]) {
    const reply = await author.operate(body);
    assert.equal(reply.type, 'error', JSON.stringify(body));
  }
  assert.equal((await read()).objects.length, 3);
  // Un ordre qui cite des post-it absents ou rangés ailleurs ne les prend pas.
  assert.equal((await author.operate({ kind: 'create', object: area, gridOrder: ['n1', 'absent'] })).code, undefined);
  const { byId } = await read();
  assert.deepEqual([byId.get('nouvelle').gridArea.noteIds, byId.get('grille').gridArea.noteIds], [[], ids(2)]);
});

test('a grid deleted from the board comes back as a grid from the history', { timeout: 12_000 }, async t => {
  const { open, owner, read, call, path } = await gridBoard(t, ids(2).map(id => sticky(id)));
  const author = await open(owner);
  const before = await read();
  assert.equal((await author.batch([...ids(2).map(id => attach(before.byId.get(id), null)), remove('grille')])).code, undefined);
  const { data } = await call(owner, `${path}/history?kind=deleted`);
  const entry = (data.history ?? data.entries ?? data).find(({ kind, objectId }) => kind === 'delete' && objectId === 'grille');
  assert.equal(entry.restorable, true);
  const restored = await call(owner, `${path}/history/${entry.revision}`, 'POST', { operationId: randomUUID(), draftScope: author.snapshot.draftScope });
  assert.equal(restored.status, 200, JSON.stringify(restored.data));
  const { byId } = await read();
  const { gridArea, h: _height, ...grid } = byId.get('grille');
  const { gridArea: _order, h: _original, ...original } = before.byId.get('grille');
  assert.deepEqual([gridArea, grid], [{ version: 1, noteIds: [] }, original]);
  for (const id of ids(2)) assert.equal(byId.get(id).frameParentId ?? null, null);
});

test('a grid, then its notes, return from the history one after the other', { timeout: 15_000 }, async t => {
  const { open, owner, read, call, path, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const author = await open(owner);
  const before = await read();
  const removal = await author.batch([...ids(3), 'grille'].map(remove));
  assert.equal(removal.code, undefined);
  const { data } = await call(owner, `${path}/history?kind=deleted`);
  const deletions = new Map((data.history ?? data.entries ?? data).map(({ objectId, revision }) => [objectId, revision]));
  const recover = async id => {
    const { status, data } = await call(owner, `${path}/history/${deletions.get(id)}`, 'POST', { operationId: randomUUID(), draftScope: author.snapshot.draftScope });
    assert.equal(status, 200, JSON.stringify(data));
  };
  await recover('grille');
  await expectOrder([]);
  // Leur place n’est connue que de la page qui les a retirés : ils se rangent dans l’ordre des récupérations.
  for (const id of ['n2', 'n1', 'n3']) await recover(id);
  await expectOrder(['n2', 'n1', 'n3']);
  assert.equal((await read()).byId.get('grille').h, before.byId.get('grille').h);
});

test('an area, then what it surrounds, return from the history one after the other', { timeout: 15_000 }, async t => {
  const area = { id: 'libre', type: 'frame', text: 'Libre', x: 2000, y: 0, w: 400, h: 400 };
  const text = { id: 'texte', type: 'text', text: 'Dedans', x: 2020, y: 40, w: 120, h: 40, frameParentId: area.id };
  const { open, owner, read, call, path } = await gridBoard(t, [sticky('n1')], { others: [area, text] });
  const author = await open(owner);
  assert.equal((await author.batch([remove('texte'), remove('libre')])).code, undefined);
  const { data } = await call(owner, `${path}/history?kind=deleted`);
  const deletions = new Map((data.history ?? data.entries ?? data).map(({ objectId, revision }) => [objectId, revision]));
  const recover = id => call(owner, `${path}/history/${deletions.get(id)}`, 'POST', { operationId: randomUUID(), draftScope: author.snapshot.draftScope });
  assert.equal((await recover('libre')).status, 200);
  assert.equal((await recover('texte')).status, 200);
  assert.equal((await read()).byId.get('texte').frameParentId, area.id);

  // Déplacée depuis son retour, la zone n’entoure plus l’objet : il revient à sa place, sans elle.
  assert.equal((await author.batch([remove('texte'), remove('libre')])).code, undefined);
  const again = await call(owner, `${path}/history?kind=deleted`);
  for (const { objectId, revision } of again.data.history ?? again.data.entries ?? again.data) deletions.set(objectId, revision);
  assert.equal((await recover('libre')).status, 200);
  assert.equal((await author.operate({ kind: 'update', objectId: 'libre', patch: { x: 5000 } })).code, undefined);
  assert.equal((await recover('texte')).status, 200);
  const { x, y, frameParentId } = (await read()).byId.get('texte');
  assert.deepEqual([x, y, frameParentId], [text.x, text.y, undefined]);
});

test('a repeated removal or return is confirmed without a second effect', { timeout: 12_000 }, async t => {
  const { open, owner, read } = await gridBoard(t, ids(3).map(id => sticky(id)));
  const author = await open(owner);
  const before = await read();
  for (const bodies of [[...ids(3), 'grille'].map(remove), ['grille', ...ids(3)].map(id => bringBack(before.byId.get(id)))]) {
    const { command } = await author.batch(bodies);
    const { revision, byId } = await read();
    author.send(command);
    await author.next(message => message.op?.id === command.operations.at(-1).id);
    const again = await read();
    assert.deepEqual([again.revision, again.byId], [revision, byId]);
  }
  assert.deepEqual((await read()).byId, before.byId);
});

test('a private round keeps the grid and its notes', { timeout: 12_000 }, async t => {
  const { open, owner, editor, call, path, expectOrder } = await gridBoard(t, ids(3).map(id => sticky(id)));
  assert.equal((await call(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false })).status, 200);
  const author = await open(editor);
  const { code } = await author.batch([...ids(3), 'grille'].map(remove));
  assert.ok(code);
  await expectOrder(ids(3));
});
