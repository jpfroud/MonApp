import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fitsUnderGrid, gatheredOthers, insideGrid, layoutGridArea, otherBox } from '../../server/grid-area-layout.mjs';
import { nativeGridAreasFromObjects } from '../../server/board-native-grid-areas.mjs';
import { newPlanner } from '../../server/planner.mjs';
import { gridMembers } from '../../server/grid-area-settle.mjs';
import { gridAreaVisual } from '../../src/grid-area.ts';
import { gridBoard, ids, place, sticky } from './grid-board-support.mjs';

const text = (id, x, y, fields = {}) => ({ id, type: 'text', text: `Texte ${id}`, x, y, w: 120, h: 40, ...fields });
const rect = (id, x, y, fields = {}) => ({ id, type: 'rect', text: '', x, y, w: 100, h: 60, fill: '#bde9e1', ...fields });
const guard = object => ({ x: object.x, y: object.y, parentId: object.frameParentId ?? null });

/** Une grille de quatre post-it (un rang de trois puis un) avec deux objets dessous. */
async function mixedBoard(t, count = 4) {
  const board = await gridBoard(t, ids(count).map((id, index) => sticky(id, { x: index * 100 })), {
    w: 370, others: [text('t', 320, 900), rect('r', 480, 980), text('dehors', 2000, 0), text('large', 2000, 200, { w: 900 })],
  });
  const editor = await board.open(board.editor, ['richCopy', 'gridAreaCopy']);
  const enter = async (user, id, patch) => {
    const object = (await board.scene()).byId.get(id);
    return user.operate({ kind: 'update', objectId: id, patch: { ...patch, frameParentId: 'grille' }, expectedFrameLayout: guard(object) });
  };
  const line = async () => {
    const { grid, order, byId } = await board.scene();
    return layoutGridArea(grid, order.map(id => byId.get(id))).below;
  };
  /** La grille est rangée, et tient ses autres objets sous ses post-it. */
  const expectOthers = async expected => {
    const { grid, order, byId } = await board.scene();
    const others = [...byId.values()].filter(object => object.frameParentId === 'grille' && object.type !== 'sticky');
    const layout = layoutGridArea(grid, order.map(id => byId.get(id)), others);
    assert.deepEqual([grid.w, grid.h], [layout.w, layout.h]);
    assert.deepEqual(order.map(id => ({ id, x: byId.get(id).x, y: byId.get(id).y })), layout.placements);
    assert.deepEqual(Object.fromEntries(others.map(({ id, x, y }) => [id, [x, y - layout.below]])), expected);
    return grid;
  };
  const start = await line();
  assert.equal((await enter(editor, 't', { x: 320, y: start })).type, 'op');
  assert.equal((await enter(editor, 'r', { x: 480, y: start + 80 })).type, 'op');
  await expectOthers({ t: [320, 0], r: [480, 80] });
  return { ...board, editorLive: editor, enter, line, expectOthers };
}

test('the block under a grid keeps its shape while notes leave and return', async t => {
  const f = await mixedBoard(t);
  const before = await f.scene();
  const { editorLive: editor } = f;
  const gone = before.byId.get('n4');
  assert.ok((await editor.operate({ kind: 'delete', objectId: 'n4' })).op);
  const shorter = await f.expectOthers({ t: [320, 0], r: [480, 80] });
  assert.ok(shorter.h < before.grid.h);
  await editor.operate({ kind: 'create', object: gone, gridPlace: place('n3', 3) });
  await f.expectOthers({ t: [320, 0], r: [480, 80] });
  const after = await f.scene();
  assert.deepEqual([after.byId.get('t'), after.byId.get('r')], [before.byId.get('t'), before.byId.get('r')]);
});

test('an object moves, grows, leaves and disappears under the notes, never over them', async t => {
  const f = await mixedBoard(t);
  const { editorLive: editor } = f;
  const start = await f.line();
  await editor.operate({ kind: 'update', objectId: 'r', patch: { x: 340, y: start + 200, h: 90 } });
  await f.expectOthers({ t: [320, 0], r: [340, 200] });
  await editor.operate({ kind: 'update', objectId: 'r', patch: { x: 340, y: 0 } });
  await f.expectOthers({ t: [320, 0], r: [340, 0] });
  const r = (await f.scene()).byId.get('r');
  await editor.operate({ kind: 'update', objectId: 'r', patch: { x: 1200, y: 40, frameParentId: null }, expectedFrameLayout: guard(r) });
  assert.equal((await f.scene()).byId.get('r').frameParentId ?? null, null);
  await f.expectOthers({ t: [320, 0] });
  await editor.operate({ kind: 'delete', objectId: 't' });
  await f.expectOthers({});
  await f.expectOrder(ids(4));
});

test('two people act at once: the last note leaves while a text arrives', async t => {
  const f = await mixedBoard(t);
  const other = await f.open(f.owner);
  const outside = (await f.scene()).byId.get('dehors');
  const start = await f.line();
  await Promise.all([
    f.editorLive.operate({ kind: 'delete', objectId: 'n4' }),
    other.operate({ kind: 'update', objectId: 'dehors', patch: { x: 330, y: start + 160, frameParentId: 'grille' }, expectedFrameLayout: guard(outside) }),
  ]);
  const { byId } = await f.scene();
  assert.equal(byId.get('dehors').frameParentId, 'grille');
  assert.equal(byId.get('t').y, await f.line());
  assert.ok(byId.get('dehors').y >= byId.get('t').y);
});

/** Une carte mentale de trois nœuds et une zone libre avec un post-it et un texte, posées sous les quatre post-it. */
async function blockBoard(t) {
  const node = (id, x, y, parent, fields) => ({ id, type: 'rect', text: id, x, y, w: 80, h: 40, mindMapParentId: parent, frameParentId: 'grille', ...fields });
  const f = await mixedBoard(t);
  const line = await f.line();
  const send = async objects => { for (const object of objects) assert.equal((await f.editorLive.operate({ kind: 'create', object })).code, undefined, object.id); };
  await send([node('sujet', 340, line + 300, null), node('idee', 450, line + 260, 'sujet'), node('suite', 450, line + 340, 'sujet'),
    { id: 'libre', type: 'frame', text: 'Libre', x: 340, y: line + 420, w: 300, h: 240, frameParentId: 'grille' },
    sticky('dedans', { x: 360, y: line + 460, frameParentId: 'libre' }), text('mot', 480, line + 600, { frameParentId: 'libre' })]);
  const names = ['sujet', 'idee', 'suite', 'libre', 'dedans', 'mot'];
  const shape = async () => {
    const { byId } = await f.scene();
    const below = await f.line();
    return Object.fromEntries(names.map(id => [id, [byId.get(id).x, byId.get(id).y - below, byId.get(id).frameParentId]]));
  };
  return { ...f, shape };
}

test('a grid keeps a whole mind map and an area with its content under its notes', async t => {
  const f = await blockBoard(t);
  const { editorLive: editor } = f;
  const start = await f.shape();
  assert.deepEqual(start, { sujet: [340, 300, 'grille'], idee: [450, 260, 'grille'], suite: [450, 340, 'grille'], libre: [340, 420, 'grille'], dedans: [360, 460, 'libre'], mot: [480, 600, 'libre'] });
  const { grid, byId } = await f.scene();
  assert.equal(grid.h, byId.get('libre').y + 240 - grid.y + 20, 'la grille va jusqu’au bas de la zone');
  // Une rangée part puis revient : tout le bloc suit, contenu de la zone compris.
  const line = await f.line();
  assert.equal((await editor.operate({ kind: 'delete', objectId: 'n4' })).code, undefined);
  assert.notEqual(await f.line(), line);
  assert.deepEqual(await f.shape(), start);
  await editor.operate({ kind: 'create', object: byId.get('n4'), gridPlace: place('n3', 3) });
  assert.deepEqual(await f.shape(), start);
  assert.deepEqual((await f.scene()).order, ids(4));
  // Un nœud poussé sur les post-it fait descendre la carte entière, sans la déformer.
  const node = (await f.scene()).byId.get('idee');
  await editor.operate({ kind: 'update', objectId: 'idee', patch: { x: 450, y: node.y - 300 } });
  const lowered = await f.shape();
  assert.deepEqual([lowered.idee[1], lowered.sujet[1], lowered.suite[1]], [0, 340, 380]);
  assert.deepEqual(lowered.mot, start.mot);
});

/** Le geste d’un post-it entre la grille et une zone qu’elle tient, puis ce que montre la page avant la réponse. */
async function moveNote(f, id, noteIds, outside) {
  const { byId, revision, draftScope } = await f.read(f.owner);
  const grid = byId.get('grille');
  const observe = id => { const { x, y, w, h, frameParentId } = byId.get(id); return { id, expected: { x, y, w, h, parentId: frameParentId ?? null } }; };
  const { x, y, w, h, text } = grid;
  const plan = { observedRevision: revision, areas: [{ id: 'grille', expected: { x, y, w, h, text, noteIds: grid.gridArea.noteIds }, next: { x, y, w, text, noteIds } }],
    notes: [...new Set([...grid.gridArea.noteIds, ...noteIds])].map(note => ({ ...observe(note), ...(note === id && outside && { outside }) })) };
  const shown = gridAreaVisual(plan, byId);
  const reply = await f.call(f.owner, `${f.path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, ...plan });
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  const { byId: after } = await f.scene();
  for (const [name, place] of shown) for (const field of ['x', 'y']) if (place[field] !== undefined) assert.ok(Math.abs(after.get(name)[field] - place[field]) < 1e-6, `${name}.${field}`);
  return { draftScope, inverse: reply.data.receipt.inverse };
}
const apply = async (f, { draftScope, inverse }) => {
  const reply = await f.call(f.owner, `${f.path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, ...inverse });
  assert.equal(reply.status, 200, JSON.stringify(reply.data));
  return { draftScope, inverse: reply.data.receipt.inverse };
};
const roughly = byId => Object.fromEntries([...byId.values()].map(({ id, x, y, w, h, frameParentId }) => [id, [x, y, w, h].map(value => Math.round(value * 1000) / 1000).concat(frameParentId ?? '')]));

test('a note goes from the grid to an area it keeps, and back, with the rows that change on the way', async t => {
  const f = await blockBoard(t);
  const start = await f.scene();
  const { x, y, w, h } = start.byId.get('libre');
  const frame = { x, y, w, h, parentId: 'grille' };
  // Le dernier post-it de sa rangée part : la zone remonte, et il garde sa place par rapport à elle.
  const left = await moveNote(f, 'n4', ids(3), { x: x + 180, y: y + 40, parentId: 'libre', frame });
  const inside = await f.scene();
  const area = inside.byId.get('libre'), note = inside.byId.get('n4');
  assert.notEqual(area.y, y);
  assert.deepEqual([note.x - area.x, note.y - area.y, note.frameParentId], [180, 40, 'libre']);
  const redo = await apply(f, left);
  assert.deepEqual(roughly((await f.scene()).byId), roughly(start.byId));
  await apply(f, redo);
  assert.deepEqual(roughly((await f.scene()).byId), roughly(inside.byId));
  // Le chemin inverse : une rangée s’ajoute, la zone descend, et l’annulation remet tout en place.
  const entered = await moveNote(f, 'n4', ids(4));
  assert.deepEqual((await f.scene()).order, ids(4));
  await apply(f, entered);
  assert.deepEqual(roughly((await f.scene()).byId), roughly(inside.byId));
});

test('the limit of a grid counts its own notes only, and an area under it cannot become a grid', async t => {
  const f = await blockBoard(t);
  const { editorLive: editor } = f;
  await editor.operate({ kind: 'create', object: { id: 'fond', type: 'frame', text: 'Fond', x: 360, y: (await f.scene()).byId.get('libre').y + 150, w: 80, h: 60, frameParentId: 'libre' } });
  const { byId, revision, draftScope } = await f.read(f.owner);
  const { x, y, w, h } = byId.get('fond');
  const expected = { x, y, w, h, parentId: 'libre', noteIds: null, notes: [] };
  const reply = await f.call(f.owner, `${f.path}/area-layouts`, 'POST', { id: randomUUID(), draftScope, observedRevision: revision, areaId: 'fond', expected, next: { ...expected, parentId: null, noteIds: [] } });
  assert.equal(reply.status, 409, JSON.stringify(reply.data));
  assert.equal(reply.data.code, 'area_layout_unavailable');
  const notes = Array.from({ length: 200 }, (_, index) => ({ type: 'sticky', id: `s${index}`, x: 0, y: 0, w: 10, h: 10, frameParentId: 'libre' }));
  assert.equal(gridMembers([{ id: 'libre', type: 'frame', frameParentId: 'grille' }, ...notes, sticky('n1', { frameParentId: 'grille' })]).notes.length, 1);
});

test('a hidden step stays hidden once its area has entered a grid', async t => {
  const f = await mixedBoard(t);
  const { editorLive: editor } = f;
  await editor.operate({ kind: 'create', object: { id: 'libre', type: 'frame', text: 'Libre', x: 3000, y: 0, w: 300, h: 240 } });
  const headers = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' };
  const plan = `${f.path}/presentation-outline`;
  const { revision, draftScope } = await f.read(f.owner);
  const empty = (await f.call(f.owner, plan, 'GET', undefined, headers)).data.outline;
  const pinned = await f.call(f.owner, plan, 'PATCH', { action: 'add', kind: 'frame', objectId: 'libre', observedRevision: revision, expectedVersion: empty.version, draftScope }, headers);
  assert.equal(pinned.status, 200, JSON.stringify(pinned.data));
  const { generation } = pinned.data.outline.steps[0];
  assert.equal((await f.call(f.owner, `${plan}/covers`, 'PATCH', { action: 'hide', objectId: 'libre', generation, draftScope }, headers)).status, 200);
  const covers = async () => (await f.open(f.reader, ['presentationOutline', 'outlineCovers'])).snapshot.outlineCovers.map(({ id }) => id);
  assert.deepEqual(await covers(), ['libre']);
  const entered = await f.enter(await f.open(f.owner), 'libre', { x: 340, y: await f.line() + 200 });
  assert.equal(entered.code, undefined);
  assert.equal((await f.scene()).byId.get('libre').frameParentId, 'grille');
  assert.deepEqual(await covers(), ['libre']);
});

test('a grid holding a mind map and an area goes through an archive and a copy', async t => {
  const f = await blockBoard(t);
  const { objects } = await f.read(f.owner);
  assert.deepEqual(nativeGridAreasFromObjects(objects), [{ objectId: 'grille', noteIds: ids(4) }]);
  const copy = await f.call(f.owner, `${f.path}/duplicate`, 'POST', {});
  assert.equal(copy.status, 201, JSON.stringify(copy.data));
  const copied = (await f.call(f.owner, `/api/boards/${copy.data.board.id}`)).data.objects;
  assert.deepEqual(copied.find(object => object.gridArea)?.gridArea.noteIds.length, 4);
  const home = name => copied.find(({ id }) => id === copied.find(({ text }) => text === name).frameParentId)?.text;
  assert.deepEqual([home('sujet'), home('Texte mot')], [copied.find(object => object.gridArea).text, 'Libre']);
});

test('resizing, moving and reordering a grid carry its block, and undo returns the same scene', async t => {
  const f = await mixedBoard(t);
  const picture = async () => Object.fromEntries([...(await f.scene()).byId.values()].map(object => [object.id, object]));
  const before = await picture();
  const { grid } = await f.scene();
  const wide = await f.organize(f.editor, { x: 340, y: 160, w: 700, text: 'Grille' }, ['n4', 'n1', 'n2', 'n3']);
  assert.equal(wide.status, 200, JSON.stringify(wide.data));
  await f.expectOthers({ t: [360, 0], r: [520, 80] });
  const { receipt } = wide.data;
  const { draftScope } = await f.read(f.editor);
  const undone = await f.call(f.editor, `${f.path}/grid-areas`, 'POST', { id: randomUUID(), draftScope, ...receipt.inverse });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  assert.deepEqual(await picture(), before);

  // Un bord ne coupe pas les objets du dessous : le rectangle finit à 280 du bord gauche.
  assert.equal((await f.organize(f.editor, { x: grid.x, y: grid.y, w: 140, text: 'Grille' }, ids(4))).status, 200);
  assert.equal((await f.scene()).grid.w, 300);
  await f.expectOthers({ t: [320, 0], r: [480, 80] });
});

test('a locked object follows its grid, and refuses to leave it', async t => {
  const f = await mixedBoard(t);
  await f.editorLive.operate({ kind: 'update', objectId: 't', patch: { locked: true } });
  await f.editorLive.operate({ kind: 'delete', objectId: 'n4' });
  await f.expectOthers({ t: [320, 0], r: [480, 80] });
  const locked = (await f.scene()).byId.get('t');
  assert.equal((await f.editorLive.operate({ kind: 'update', objectId: 't', patch: { x: 0, frameParentId: null }, expectedFrameLayout: guard(locked) })).code, 'object_locked');
  assert.equal((await f.organize(f.editor, { x: 500, y: 100, w: 370, text: 'Grille' }, ids(3))).status, 200);
  await f.expectOthers({ t: [520, 0], r: [680, 80] });
});

test('planners, other grids and strangers stay out of a grid', async t => {
  const f = await mixedBoard(t);
  const { editorLive: editor } = f;
  await editor.operate({ kind: 'create', object: { id: 'zone', type: 'frame', text: 'Zone', x: 3000, y: 0, w: 200, h: 200, points: newPlanner({ x: 0, y: 0 }, randomUUID).zone.points } });
  assert.equal((await f.enter(editor, 'zone', { x: 320, y: 500 })).code, 'grid_area_managed');
  const reader = await f.open(f.reader);
  assert.equal((await reader.operate({ kind: 'update', objectId: 'r', patch: { x: 320 } })).type, 'error');
  await f.expectOthers({ t: [320, 0], r: [480, 80] });
});

test('a mixed grid goes through an archive and a copy; an object over the notes makes it a free area', async t => {
  const f = await mixedBoard(t);
  const archive = await f.call(f.owner, `${f.path}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '3' });
  assert.equal(archive.status, 200, JSON.stringify(archive.data));
  const { objects } = await f.read(f.owner);
  assert.deepEqual(nativeGridAreasFromObjects(objects), [{ objectId: 'grille', noteIds: ids(4) }]);
  assert.deepEqual(archive.data.gridAreas, [{ objectId: 'grille', noteIds: ids(4) }]);
  const copy = await f.call(f.owner, `${f.path}/duplicate`, 'POST', {});
  assert.equal(copy.status, 201, JSON.stringify(copy.data));
  const copied = (await f.call(f.owner, `/api/boards/${copy.data.board.id}`)).data.objects;
  assert.deepEqual(copied.find(object => object.type === 'frame').gridArea.noteIds.length, 4);
  assert.equal(copied.filter(object => object.frameParentId && object.type !== 'sticky').length, 2);
  const over = objects.map(object => object.id === 't' ? { ...object, y: 100 } : object);
  assert.deepEqual(nativeGridAreasFromObjects(over), []);
});

test('gathering closes the empty bands but keeps rows and groups whole', () => {
  const others = [rect('a', 0, 100), rect('b', 200, 130), rect('c', 0, 600), text('g1', 0, 900, { groupId: 'g' }), text('g2', 0, 1200, { groupId: 'g' })];
  assert.deepEqual(gatheredOthers(others, 50).map(({ id, y }) => [id, y]), [['a', 50], ['b', 80], ['c', 164], ['g1', 248], ['g2', 548]]);
  const close = [rect('a', 0, 100), rect('b', 0, 165)];
  assert.deepEqual(gatheredOthers(close, 0).map(({ y }) => y), [0, 65]);
  assert.equal(insideGrid({ x: 0, w: 300 }, { x: -50, w: 100 }), 20);
  assert.equal(insideGrid({ x: 0, w: 300 }, { x: 280, w: 100 }), 180);
  assert.equal(insideGrid({ x: 0, w: 300 }, { x: 0, w: 301 }), undefined);
  assert.deepEqual(otherBox({ id: 'l', type: 'line', x: 100, y: 100, w: -40, h: -30 }), { x: 60, y: 70, w: 40, h: 30 });
  assert.equal(fitsUnderGrid({ type: 'rect', mindMapParentId: null }), true);
  assert.equal(fitsUnderGrid({ type: 'frame' }), true);
  assert.equal(fitsUnderGrid({ type: 'frame', gridArea: { version: 1, noteIds: [] } }), false);
});
