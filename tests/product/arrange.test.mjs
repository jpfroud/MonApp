import assert from 'node:assert/strict';
import test from 'node:test';
import { arrange, hiddenMembersOfSelectedGroups, selectionWithGroups } from '../../src/arrange.ts';
import { copyObjects } from '../../src/clipboard.ts';

const note = (id, values = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 50, ...values });

test('alignment moves an existing group without changing member spacing', () => {
  const first = note('one', { y: 80, groupId: 'group' });
  const second = note('two', { y: 130, groupId: 'group' });
  const target = note('target', { y: 20 });
  const board = [first, second, target];
  const selected = selectionWithGroups(board, [second.id, target.id]);
  assert.deepEqual(selected, board);
  assert.deepEqual(arrange(board, selected, 'top'), [
    { objectId: 'one', patch: { y: 20 } }, { objectId: 'two', patch: { y: 70 } },
  ]);
});

test('distribution preserves object order even with intersecting uneven bounds', () => {
  const board = [note('wide', { w: 200 }), note('middle', { x: 20, w: 10 }), note('last', { x: 35, w: 20 })];
  assert.deepEqual(arrange(board, board, 'spread-x'), [
    { objectId: 'middle', patch: { x: 200 } }, { objectId: 'last', patch: { x: 210 } },
  ]);
});

test('dependent connectors retain their anchors during geometric layout', () => {
  const first = note('first', { x: 50, y: 75, groupId: 'group' });
  const second = note('second', { x: 220, y: 125, groupId: 'group' });
  const connector = note('connector', { type: 'connector', x: 100, y: 100, w: 170, h: 50, fromId: 'first', toId: 'second' });
  const target = note('target');
  assert.throws(() => arrange([first, second, connector, target], [connector, target], 'left'), /Groupez le connecteur/);
  const lineInGroup = { ...connector, groupId: 'group' };
  const grouped = [first, second, lineInGroup, target];
  assert.deepEqual(arrange(grouped, grouped, 'left').map(change => change.patch.x), [0, 170, 50]);
});

test('duplicating a group gives it independent membership and links', () => {
  const first = note('first', { groupId: 'original-group' });
  const second = note('second', { x: 200, groupId: 'original-group' });
  const connector = note('connector', { type: 'connector', groupId: 'original-group', fromId: first.id, toId: second.id });
  const [firstCopy, secondCopy, lineCopy] = copyObjects([first, second, connector]);
  assert.notEqual(firstCopy.groupId, first.groupId);
  assert.equal(secondCopy.groupId, firstCopy.groupId);
  assert.equal(lineCopy.groupId, firstCopy.groupId);
  assert.equal(lineCopy.fromId, firstCopy.id);
  assert.equal(lineCopy.toId, secondCopy.id);
});

test('movement adds hidden members only when every visible member of that group is selected', () => {
  const first = note('first', { groupId: 'group' });
  const second = note('second', { groupId: 'group' });
  const hidden = note('hidden', { groupId: 'group' });
  const otherVisible = note('other-visible', { groupId: 'other' });
  const otherHidden = note('other-hidden', { groupId: 'other' });
  const ungrouped = note('ungrouped');
  const visible = [first, second, otherVisible];
  const objects = [first, second, hidden, otherVisible, otherHidden, ungrouped];
  assert.deepEqual(hiddenMembersOfSelectedGroups(objects, visible, [first.id]), []);
  assert.deepEqual(hiddenMembersOfSelectedGroups(objects, visible, [first.id, second.id]), [hidden]);
  assert.deepEqual(hiddenMembersOfSelectedGroups(objects, visible, [first.id, second.id, otherVisible.id]), [hidden, otherHidden]);
  assert.deepEqual(hiddenMembersOfSelectedGroups(objects, visible, [first.id, second.id, hidden.id]), []);
});

test('packing a row, column, grid or type bands keeps deterministic spacing for uneven objects', () => {
  const board = [
    note('a', { x: 120 }),
    note('b', { type: 'rect', x: 10, y: 60, w: 40, h: 70 }),
    note('c', { x: 80, y: 45, w: 60, h: 40 }),
    note('d', { type: 'rect', x: 220, y: 110, w: 110, h: 25 }),
  ];
  const layouts = {
    'pack-row': [[158, 0], [10, 0], [74, 0], [282, 0]],
    'pack-column': [[10, 0], [10, 138], [10, 74], [10, 232]],
    // « b » et « c » sont sur la même rangée : « b », à gauche, se lit d’abord.
    'pack-grid': [[10, 0], [134, 0], [10, 94], [134, 94]],
    'pack-type': [[10, 0], [10, 98], [134, 0], [74, 98]],
  };
  for (const [mode, expected] of Object.entries(layouts)) {
    const changes = arrange(board, board, mode);
    const packed = board.map(object => ({ ...object, ...changes.find(change => change.objectId === object.id)?.patch }));
    assert.deepEqual(packed.map(({ x, y }) => [x, y]), expected, mode);
    assert.deepEqual(packed.map(({ w, h }) => [w, h]), board.map(({ w, h }) => [w, h]), mode);
    assert.deepEqual(arrange(packed, packed, mode), [], mode);
  }
});

test('packing moves a frame, its nested contents and a group spanning its boundary in a single guarded translation', () => {
  const outside = note('outside');
  const frame = note('frame', { type: 'frame', x: 300, y: 80, w: 200, h: 180 });
  const inner = note('inner', { type: 'frame', x: 320, y: 90, frameParentId: frame.id });
  const child = note('child', { x: 330, y: 100, frameParentId: inner.id, groupId: 'mixed' });
  const mate = note('mate', { x: 620, y: 195, groupId: 'mixed' });
  const board = [outside, frame, inner, child, mate];
  const selection = [outside, frame, inner, mate];
  assert.deepEqual(arrange(board, selection, 'pack-row'), [frame, inner, child, mate].map(object => ({
    objectId: object.id, patch: { x: object.x - 176, y: object.y - 80 },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null },
  })));
  const locked = board.map(object => object === child ? { ...object, locked: true } : object);
  assert.throws(() => arrange(locked, selection, 'pack-row'), /Déverrouillez/);
  assert.throws(() => arrange(board, [outside, frame], 'pack-row'), /groupe entier/);
});

test('a freely anchored connector follows positioned objects and an external free end is never moved indirectly', () => {
  const first = note('first');
  const second = note('second', { x: 180, y: 80 });
  const connector = note('connector', { type: 'connector', fromId: first.id, toId: second.id });
  const board = [first, second, connector];
  assert.deepEqual(arrange(board, board, 'pack-row').map(change => change.objectId), [second.id]);
  const partial = { ...connector, toId: undefined };
  assert.throws(() => arrange([first, second, partial], [first, second, partial], 'pack-row'), /points d’ancrage/);
});

test('une rangée posée à la main garde son ordre quand on la range en grille (A19, K54)', () => {
  const note = (id, x, y) => ({ id, type: 'sticky', x, y, w: 160, h: 160 });
  const notes = [note('1', 0, 4), note('2', 180, 9), note('3', 360, 0), note('4', 540, 6), note('5', 0, 204), note('6', 180, 212), note('7', 360, 206), note('8', 540, 199)];
  const placed = new Map(arrange(notes, notes, 'pack-grid').map(({ objectId, patch }) => [objectId, patch]));
  const after = notes.map(object => ({ ...object, ...placed.get(object.id) }));
  assert.equal(after.sort((a, b) => a.y - b.y || a.x - b.x).map(({ id }) => id).join(''), '12345678');
});

test('ranger en grille deux fois ne bouge plus rien, même avec des hauteurs mêlées', () => {
  const note = (id, x, y, h) => ({ id, type: 'sticky', x, y, w: 160, h });
  const apply = objects => {
    const placed = new Map(arrange(objects, objects, 'pack-grid').map(({ objectId, patch }) => [objectId, patch]));
    return objects.map(object => ({ ...object, ...placed.get(object.id) }));
  };
  const once = apply([note('A', 0, 0.1, 160), note('B', 200, 0.7, 50), note('C', 0, 300.3, 90), note('D', 200, 300, 200)]);
  const round = objects => objects.map(({ x, y }) => [Math.round(x * 100), Math.round(y * 100)]);
  assert.deepEqual(round(apply(once)), round(once));
  // Le grand à gauche se lit avant le petit à sa droite, posé un peu plus haut.
  const [tall, small] = apply([note('grand', 0, 4, 160), note('petit', 400, 0, 50)]);
  assert.ok(tall.x < small.x);
});
