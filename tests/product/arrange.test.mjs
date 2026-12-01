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
