import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { carryAttachments } from '../../src/area-release.ts';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { columnTag, isPlanner, isPlannerColumn, movedTags, newPlanner, nextColumn, plannersOf } from '../../server/planner.mjs';
import { areaScene, prepareAreaDrag } from '../../src/frame-layout.ts';
import { gridAreaPlan } from '../../src/grid-area.ts';
import { gridBoard, sticky } from './grid-board-support.mjs';

/** Tableau avec un planificateur neuf et des post-it libres, loin de lui. */
async function plannerBoard(t, count = 3) {
  const notes = Array.from({ length: count }, (_, index) => sticky(`p${index + 1}`, { x: 2000 + index * 200, y: 0, w: 160, h: 160 }));
  const board = await gridBoard(t, [], { others: notes });
  const { call, path, read, owner } = board;
  const { zone, columns } = newPlanner({ x: 0, y: 1000 }, randomUUID);
  const place = async (body) => {
    const { draftScope } = await read(owner);
    const reply = await call(owner, `${path}/scene-placements`, 'POST', { id: randomUUID(), draftScope, ...body });
    assert.ok(reply.status < 300, JSON.stringify(reply.data));
    return reply.data;
  };
  const placed = await place({ action: 'place', scene: { objects: [zone, ...columns.map(({ gridArea, ...column }) => column)],
    gridAreas: columns.map(({ id }) => ({ objectId: id, noteIds: [] })) } });
  const state = async () => {
    const { byId } = await read(owner);
    const planner = plannersOf([...byId.values()]).find(found => found.zone.id === zone.id);
    return { byId, planner, titles: planner?.columns.map(column => column.text), held: planner?.columns.map(column => column.gridArea.noteIds) };
  };
  /** Le planificateur est exactement rangé : colonnes égales, alignées, zone à leur taille, post-it à leur place. */
  const expectArranged = async () => {
    const found = await state();
    const { zone: area, columns: cells } = found.planner;
    for (const [index, column] of cells.entries()) {
      assert.deepEqual([column.w, column.h, column.y], [cells[0].w, cells[0].h, cells[0].y], 'colonnes égales et alignées');
      assert.equal(column.x, area.x + 20 + index * (column.w + 16));
      const { placements, h } = layoutGridArea(column, column.gridArea.noteIds.map(id => found.byId.get(id)));
      assert.equal(h, column.h);
      assert.deepEqual(placements.map(({ id }) => [found.byId.get(id).x, found.byId.get(id).y]), placements.map(({ x, y }) => [x, y]));
    }
    assert.equal(area.w, cells.length * cells[0].w + (cells.length - 1) * 16 + 40);
    assert.equal(area.y + area.h, cells[0].y + cells[0].h + 20);
    return found;
  };
  const organize = async (edit, user = owner) => {
    const { byId, revision, draftScope } = await read(user);
    const plan = edit.inverse ?? gridAreaPlan(byId, revision, edit(byId));
    return call(user, `${path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, ...plan });
  };
  const done = reply => { assert.equal(reply.status, 200, JSON.stringify(reply.data)); return reply.data.receipt; };
  const move = (id, column, index = 0) => organize(byId => ({ kind: 'note', source: byId.get(id), destination: { areaId: column, index } }));
  return { ...board, zone, columns, place, placed, state, expectArranged, organize, done, move };
}

test('the title of a column becomes a tag, and tags follow the column', () => {
  assert.equal(columnTag('  À faire '), 'À faire');
  assert.equal(columnTag(''), null);
  assert.equal(columnTag('x'.repeat(50)).length, 32);
  assert.deepEqual(movedTags(['Client', 'À faire'], ['À faire', 'Fait'], 'Fait', 20), ['Client', 'Fait']);
  assert.equal(movedTags(['Fait'], ['À faire', 'Fait'], 'Fait', 20), undefined);
  assert.deepEqual(movedTags(Array.from({ length: 20 }, (_, index) => `e${index}`), [], 'Fait', 20), undefined, 'un post-it plein garde ses étiquettes');
});

test('a planner is placed whole, and undone whole', { timeout: 30_000 }, async t => {
  const { state, expectArranged, place, placed, zone } = await plannerBoard(t);
  const { titles, planner } = await expectArranged();
  assert.deepEqual(titles, ['À faire', 'En cours', 'Fait']);
  assert.ok(isPlanner(planner.zone) && planner.columns.every(isPlannerColumn));
  await place({ action: 'undo', previousId: placed.receipt.id });
  assert.equal((await state()).byId.has(zone.id), false);
});

test('a note takes the tag of its column, changes it, and undoing puts both back', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing], expectArranged, move, done, organize, call, path, read, owner } = await plannerBoard(t);
  const first = done(await move('p1', todo.id));
  assert.deepEqual((await expectArranged()).byId.get('p1').tags, ['À faire']);
  const second = done(await move('p1', doing.id));
  assert.deepEqual((await expectArranged()).byId.get('p1').tags, ['En cours']);
  done(await organize(second));
  let { byId, held } = await expectArranged();
  assert.deepEqual([byId.get('p1').tags, held], [['À faire'], [['p1'], [], []]]);
  done(await organize(first));
  ({ byId, held } = await expectArranged());
  assert.deepEqual([byId.get('p1').tags, byId.get('p1').x, held], [[], 2000, [[], [], []]]);

  // Créé dans la colonne, puis annulé et rétabli.
  const note = { ...sticky('neuf'), w: 160, h: 160 };
  const made = done(await organize(all => ({ kind: 'create-note', source: all.get(todo.id), note, index: 0 })));
  assert.deepEqual((await expectArranged()).byId.get('neuf').tags, ['À faire']);
  const removed = done(await organize(made));
  assert.equal((await expectArranged()).byId.has('neuf'), false);
  done(await organize(removed));
  assert.deepEqual((await expectArranged()).byId.get('neuf').tags, ['À faire']);
  const { revision } = await read(owner);
  assert.ok(revision && call && path);
});

test('columns grow together, take the widest note, and give the room back', { timeout: 30_000 }, async t => {
  const { columns: [todo], expectArranged, move, done, organize, state } = await plannerBoard(t, 5);
  const before = (await state()).planner.zone;
  const receipts = [];
  for (const id of ['p1', 'p2', 'p3', 'p4']) receipts.push(done(await move(id, todo.id)));
  const { planner } = await expectArranged();
  assert.ok(planner.zone.h > before.h);
  for (const receipt of receipts.reverse()) done(await organize(receipt));
  const after = (await expectArranged()).planner.zone;
  assert.deepEqual([after.w, after.h], [before.w, before.h]);
});

test('renaming a column renames the tag of its notes, and a full column can leave its notes under the planner', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing, over], expectArranged, move, done, open, owner, read } = await plannerBoard(t);
  for (const id of ['p1', 'p2']) done(await move(id, todo.id));
  const live = await open(owner);
  assert.equal(live.snapshot.planners, true);
  const renamed = await live.operate({ kind: 'update', objectId: todo.id, patch: { text: 'Prêt' } });
  assert.equal(renamed.code, undefined, renamed.message);
  let { byId } = await expectArranged();
  assert.deepEqual([byId.get('p1').tags, byId.get('p2').tags], [['Prêt'], ['Prêt']]);

  const release = id => ({ kind: 'update', objectId: id, patch: { frameParentId: null },
    expectedFrameLayout: { x: byId.get(id).x, y: byId.get(id).y, parentId: todo.id } });
  const reply = await live.batch([release('p1'), release('p2'), { kind: 'delete', objectId: todo.id }]);
  assert.equal(reply.code, undefined, reply.message);
  const kept = await expectArranged();
  assert.deepEqual(kept.titles, ['En cours', 'Fait']);
  for (const id of ['p1', 'p2']) {
    const note = kept.byId.get(id);
    assert.ok(note.y >= kept.planner.zone.y + kept.planner.zone.h, `sous le planificateur : ${JSON.stringify([note, kept.planner.zone])}`);
    assert.deepEqual([note.frameParentId ?? null, note.tags], [null, ['Prêt']]);
  }

  // Annuler rend la colonne à son rang, avec ses post-it.
  const { gridArea, ...column } = byId.get(todo.id);
  const back = id => ({ kind: 'update', objectId: id, patch: { frameParentId: todo.id },
    expectedFrameLayout: { x: kept.byId.get(id).x, y: kept.byId.get(id).y, parentId: null } });
  const undone = await live.batch([{ kind: 'create', object: column, gridOrder: ['p1', 'p2'] }, back('p1'), back('p2')]);
  assert.equal(undone.code, undefined, undone.message);
  const again = await expectArranged();
  assert.deepEqual([again.titles, again.held[0]], [['Prêt', 'En cours', 'Fait'], ['p1', 'p2']]);

  // Une colonne de plus au bout, puis déplacée au début, puis remise.
  const { planner } = again;
  const extra = nextColumn(planner.zone, planner.columns, randomUUID(), 'Bloqué');
  assert.equal((await live.operate({ kind: 'create', object: extra, gridOrder: [] })).code, undefined);
  assert.deepEqual((await expectArranged()).titles, ['Prêt', 'En cours', 'Fait', 'Bloqué']);
  assert.ok(doing && over && read);
});

test('a deleted column leaves its area and mind map under the planner, whole', { timeout: 30_000 }, async t => {
  const { columns: [todo], expectArranged, open, owner, read } = await plannerBoard(t);
  const live = await open(owner);
  const inside = { frameParentId: todo.id };
  const y = todo.y + 200;
  for (const object of [{ id: 'libre', type: 'frame', text: 'Libre', x: todo.x + 20, y, w: 150, h: 120, ...inside }, sticky('dedans', { x: todo.x + 30, y: y + 30, w: 60, h: 60, frameParentId: 'libre' }),
    { id: 'sujet', type: 'rect', text: 'Sujet', x: todo.x + 20, y: y + 200, w: 60, h: 40, mindMapParentId: null, ...inside }, { id: 'idee', type: 'rect', text: 'Idée', x: todo.x + 100, y: y + 250, w: 60, h: 40, mindMapParentId: 'sujet', ...inside }]) {
    assert.equal((await live.operate({ kind: 'create', object })).code, undefined, object.id);
  }
  const { byId } = await read(owner);
  const release = id => ({ kind: 'update', objectId: id, patch: { frameParentId: null }, expectedFrameLayout: { x: byId.get(id).x, y: byId.get(id).y, parentId: todo.id } });
  const reply = await live.batch([...['libre', 'sujet', 'idee'].map(release), { kind: 'delete', objectId: todo.id }]);
  assert.equal(reply.code, undefined, reply.message);
  const { byId: after, planner } = await expectArranged();
  const gap = (map, a, b) => [map.get(a).x - map.get(b).x, map.get(a).y - map.get(b).y];
  for (const [a, b] of [['dedans', 'libre'], ['idee', 'sujet'], ['sujet', 'libre']]) assert.deepEqual(gap(after, a, b), gap(byId, a, b));
  assert.ok(after.get('libre').y >= planner.zone.y + planner.zone.h);
  assert.equal(after.get('dedans').frameParentId, 'libre');
});

test('a column deleted with the area it holds leaves the content of that area under the planner', { timeout: 30_000 }, async t => {
  const { columns: [todo], expectArranged, open, owner, read } = await plannerBoard(t);
  const live = await open(owner);
  for (const object of [{ id: 'libre', type: 'frame', text: 'Libre', x: todo.x + 20, y: todo.y + 200, w: 150, h: 120, frameParentId: todo.id }, sticky('dedans', { x: todo.x + 30, y: todo.y + 230, w: 60, h: 60, frameParentId: 'libre' })]) {
    assert.equal((await live.operate({ kind: 'create', object })).code, undefined, object.id);
  }
  const { x, y } = (await read(owner)).byId.get('dedans');
  const reply = await live.batch([{ kind: 'update', objectId: 'dedans', patch: { frameParentId: null }, expectedFrameLayout: { x, y, parentId: 'libre' } },
    { kind: 'delete', objectId: 'libre' }, { kind: 'delete', objectId: todo.id }]);
  assert.equal(reply.code, undefined, reply.message);
  const { byId, planner } = await expectArranged();
  assert.ok(byId.get('dedans').y >= planner.zone.y + planner.zone.h);
  // L’annulation rend l’objet à sa zone et à sa place, comme la page l’envoie.
  const back = carryAttachments([{ kind: 'create', object: todo }, { kind: 'create', object: { id: 'libre', type: 'frame', text: 'Libre', x: todo.x + 20, y: todo.y + 200, w: 150, h: 120, frameParentId: todo.id } },
    { kind: 'update', objectId: 'dedans', patch: { frameParentId: 'libre' }, expectedFrameLayout: { x, y, parentId: null } }], id => byId.get(id));
  const [{ object: { gridArea, ...column } }, ...rest] = back;
  const undone = await live.batch([{ kind: 'create', object: column, gridOrder: [] }, ...rest]);
  assert.equal(undone.code, undefined, undone.message);
  const again = (await expectArranged()).byId;
  assert.deepEqual([again.get('dedans').frameParentId, again.get('dedans').x - again.get('libre').x, again.get('dedans').y - again.get('libre').y], ['libre', 10, 30]);
});

test('a dragged column takes the nearest rank, undo gives it back, and resizing the planner resizes its columns', { timeout: 30_000 }, async t => {
  const { columns: [todo, , over], zone, expectArranged, move, organize, done, open, owner } = await plannerBoard(t);
  done(await move('p1', todo.id));
  for (const [id, dx, titles] of [[todo.id, 450, ['En cours', 'Fait', 'À faire']], [over.id, -400, ['Fait', 'À faire', 'En cours']], [todo.id, 190, ['En cours', 'À faire', 'Fait']]]) {
    const before = await expectArranged();
    const receipt = done(await organize(byId => {
      const source = byId.get(id);
      return { kind: 'geometry', source, geometry: { x: source.x + dx, y: source.y + 15, w: source.w } };
    }));
    assert.deepEqual((await expectArranged()).titles, titles);
    done(await organize(receipt));
    const after = await expectArranged();
    assert.deepEqual(after.titles, before.titles);
    assert.deepEqual(after.byId.get('p1'), before.byId.get('p1'));
  }
  const live = await open(owner);
  const { planner } = await expectArranged();
  const resized = await live.operate({ kind: 'update', objectId: zone.id, patch: { w: 1192, h: 900 } });
  assert.equal(resized.code, undefined, resized.message);
  const large = await expectArranged();
  assert.deepEqual([large.planner.zone.w, large.planner.zone.h, large.planner.columns[0].w], [1192, 900, (1192 - 72) / 3]);
  assert.equal((await live.operate({ kind: 'update', objectId: zone.id, patch: { w: planner.zone.w, h: planner.zone.h } })).code, undefined);
  assert.deepEqual((await expectArranged()).planner.zone, planner.zone);
});

test('two people fill the same planner at once, and a deleted note closes its row', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing], expectArranged, organize, done, editor, open, owner } = await plannerBoard(t);
  const into = (id, column) => byId => ({ kind: 'note', source: byId.get(id), destination: { areaId: column, index: 0 } });
  // Deux colonnes différentes : la hauteur de l’une ne refuse pas l’autre.
  const replies = await Promise.all([organize(into('p1', todo.id)), organize(into('p2', doing.id), editor)]);
  replies.forEach(done);
  done(await organize(into('p3', todo.id)));
  const live = await open(owner);
  const before = await expectArranged();
  assert.equal((await live.operate({ kind: 'delete', objectId: 'p3' })).code, undefined);
  assert.deepEqual((await expectArranged()).held, [['p1'], ['p2'], []]);
  assert.equal((await live.operate({ kind: 'create', object: before.byId.get('p3'), gridPlace: { after: null, index: 0 } })).code, undefined);
  assert.deepEqual((await expectArranged()).byId.get('p3').tags, ['À faire']);
});

test('a locked note keeps its column and its tags, without stopping a rename', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing], expectArranged, move, done, open, owner } = await plannerBoard(t);
  for (const id of ['p1', 'p2']) done(await move(id, todo.id));
  const live = await open(owner);
  assert.equal((await live.operate({ kind: 'update', objectId: 'p1', patch: { locked: true } })).code, undefined);
  await assert.rejects(async () => done(await move('p1', doing.id)), 'une note verrouillée ne change pas de colonne');
  assert.deepEqual((await expectArranged()).byId.get('p1').tags, ['À faire']);
  assert.equal((await live.operate({ kind: 'update', objectId: todo.id, patch: { text: 'Prêt' } })).code, undefined);
  const { byId, titles, held } = await expectArranged();
  assert.deepEqual([byId.get('p1').tags, byId.get('p2').tags, titles[0], [...held[0]].sort()], [['À faire'], ['Prêt'], 'Prêt', ['p1', 'p2']]);
});

test('a locked planner refuses to lose a column, since its frame would shrink', { timeout: 30_000 }, async t => {
  const { columns: [, doing], state, open, owner } = await plannerBoard(t);
  const live = await open(owner);
  const zoneId = (await state()).planner.zone.id;
  assert.equal((await live.operate({ kind: 'update', objectId: zoneId, patch: { locked: true } })).code, undefined);
  const before = (await state()).byId;
  const refused = await live.operate({ kind: 'delete', objectId: doing.id });
  assert.equal(refused.code, 'object_locked');
  assert.match(refused.message, /^Le planificateur est verrouillé/u);
  const after = (await state()).byId;
  assert.equal(after.get(zoneId).w, before.get(zoneId).w);
  assert.ok(after.has(doing.id));
});

test('a note changes column during a vote without touching its ballots', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing], expectArranged, move, done, call, path, owner, editor } = await plannerBoard(t);
  done(await move('p1', todo.id));
  const vote = { action: 'start', id: randomUUID(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null };
  assert.equal((await call(owner, `${path}/voting`, 'POST', vote)).status, 200);
  assert.equal((await call(editor, `${path}/voting`, 'POST', { action: 'vote', id: vote.id, expectedVersion: 0, votes: ['p1'] })).status, 200);
  done(await move('p1', doing.id));
  assert.deepEqual((await expectArranged()).byId.get('p1').tags, ['En cours']);
  assert.equal((await call(owner, `${path}/voting`, 'POST', { action: 'close', id: vote.id })).status, 200);
  assert.match(JSON.stringify((await call(owner, `${path}/voting/${vote.id}`)).data), /"p1"/u);
});

test('during a private round, a rename leaves the tags of the notes alone', { timeout: 30_000 }, async t => {
  const { columns: [todo], state, move, done, call, path, owner, open } = await plannerBoard(t);
  done(await move('p1', todo.id));
  const live = await open(owner);
  const started = await call(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  await live.operate({ kind: 'update', objectId: todo.id, patch: { text: 'Prêt' } });
  assert.deepEqual((await state()).byId.get('p1').tags, ['À faire']);
});

test('a lock holds its place in the planner, whoever moves the other columns', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing, over], expectArranged, state, move, done, open, owner } = await plannerBoard(t);
  done(await move('p1', doing.id));
  const live = await open(owner);
  assert.equal((await live.operate({ kind: 'update', objectId: 'p1', patch: { locked: true } })).code, undefined);
  const before = await state();
  const { zone } = before.planner;
  // « Fait » amené devant : la note verrouillée de « En cours » changerait de place.
  const { byId } = before;
  const [from, note] = [byId.get(over.id), byId.get('p1')];
  assert.equal((await live.operate({ kind: 'update', objectId: from.id, patch: { x: zone.x + 21 } })).code !== undefined, true);
  const after = await state();
  assert.deepEqual([after.titles, after.byId.get('p1').x], [before.titles, note.x]);
  // La hauteur commune, elle, peut changer.
  for (const id of ['p2', 'p3']) done(await move(id, todo.id));
  await expectArranged();
});

test('two deleted columns leave their notes side by side, never on top of each other', { timeout: 30_000 }, async t => {
  const { columns: [todo, , over], state, expectArranged, move, done, open, owner } = await plannerBoard(t, 4);
  for (const [id, column] of [['p1', todo], ['p2', todo], ['p3', over], ['p4', over]]) done(await move(id, column.id));
  const live = await open(owner);
  for (const [column, notes] of [[todo, ['p1', 'p2']], [over, ['p3', 'p4']]]) {
    const { byId } = await state();
    const reply = await live.batch([...notes.map(id => ({ kind: 'update', objectId: id, patch: { frameParentId: null },
      expectedFrameLayout: { x: byId.get(id).x, y: byId.get(id).y, parentId: column.id } })), { kind: 'delete', objectId: column.id }]);
    assert.equal(reply.code, undefined, reply.message);
  }
  const { byId, planner } = await expectArranged();
  const notes = ['p1', 'p2', 'p3', 'p4'].map(id => byId.get(id));
  for (const [index, first] of notes.entries()) {
    assert.ok(first.y >= planner.zone.y + planner.zone.h);
    for (const other of notes.slice(index + 1)) {
      assert.ok(first.x >= other.x + other.w || other.x >= first.x + first.w || first.y >= other.y + other.h || other.y >= first.y + first.h, `${first.id} et ${other.id} se couvrent`);
    }
  }
});

test('undoing a move still works after another column made them all taller', { timeout: 30_000 }, async t => {
  const { columns: [todo, doing, over], expectArranged, state, move, organize, done, editor } = await plannerBoard(t, 5);
  const first = done(await move('p1', todo.id));
  const height = (await state()).planner.columns[0].h;
  for (const id of ['p2', 'p3', 'p4', 'p5']) done(await organize(byId => ({ kind: 'note', source: byId.get(id), destination: { areaId: over.id, index: 0 } }), editor));
  assert.ok((await state()).planner.columns[0].h > height);
  done(await organize({ inverse: first.inverse }));
  assert.deepEqual((await expectArranged()).held.map(held => held.length), [0, 0, 4]);
  assert.ok(doing);
});

test('a planner moved without its columns takes them back', { timeout: 30_000 }, async t => {
  const { zone, expectArranged, move, done, open, owner, columns: [todo] } = await plannerBoard(t);
  done(await move('p1', todo.id));
  const live = await open(owner);
  const reply = await live.operate({ kind: 'update', objectId: zone.id, patch: { x: 5000, y: 4000 } });
  assert.equal(reply.code, undefined, reply.message);
  const { titles, planner } = await expectArranged();
  assert.deepEqual([titles, planner.zone.x, planner.zone.y], [['À faire', 'En cours', 'Fait'], 5000, 4000]);
});

test('a planner that holds a locked note does not leave without its column', () => {
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const drag = locked => {
    const note = sticky('p1', { x: 240, y: 100, frameParentId: columns[1].id, locked });
    const objects = [zone, ...columns.map((column, index) => index === 1 ? { ...column, gridArea: { version: 1, noteIds: ['p1'] } } : column), note];
    return prepareAreaDrag(areaScene(objects, { carryGrids: true, lockedContent: true }), [zone.id]);
  };
  const free = drag(false);
  assert.equal(free.ok && free.drag.objects.length, 5);
  assert.equal(drag(true).code ?? drag(true).error?.code, 'frame_layout_locked');
});
