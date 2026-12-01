import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectDiagramFrame } from '../../src/diagram-frame.ts';

const object = (id, type, fields = {}) => ({ id, type, x: 25, y: 30, w: 60, h: 40, ...fields });
const frame = object('root', 'frame');
const nested = object('nested', 'frame', { frameParentId: frame.id });
const first = object('first', 'rect', { frameParentId: frame.id });
const second = object('second', 'ellipse', { frameParentId: nested.id });
const outside = object('outside', 'rect');
const line = (id, fromId, toId, fields = {}) => object(id, 'connector', { fromId, toId, ...fields });
const ids = objects => objects.map(item => item.id);

test('diagram projection uses frame membership and retains board order for internal and inferred connectors', () => {
  const internal = line('internal', first.id, second.id, { frameParentId: nested.id });
  const crossing = line('crossing', first.id, outside.id, { frameParentId: frame.id });
  const inferred = line('inferred', second.id, first.id);
  const externalLoop = line('inferred-loop', second.id, second.id);
  const unavailable = line('orphan-link', first.id, 'missing', { frameParentId: frame.id });
  const invalidAnchor = line('line-anchor', first.id, crossing.id, { frameParentId: frame.id });
  const attachedArrow = object('attached-arrow', 'arrow', { frameParentId: frame.id, fromId: first.id });
  const exteriorArrow = object('exterior-arrow', 'arrow', { fromId: first.id, toId: second.id });
  const sibling = object('sibling', 'frame');
  const unrelatedLink = line('sibling-link', first.id, second.id, { frameParentId: sibling.id });
  const exteriorFreeEnd = line('exterior-free-end', first.id);
  const group = object('grouped', 'rect', { frameParentId: frame.id, groupId: 'mixed' });
  const floating = object('floating', 'rect', { groupId: group.groupId });
  const board = [outside, inferred, first, frame, crossing, unavailable, invalidAnchor, internal, attachedArrow,
    nested, second, sibling, unrelatedLink, exteriorArrow, exteriorFreeEnd, group, floating, externalLoop];

  const preview = projectDiagramFrame(board, frame.id);
  assert.equal(preview.frame, frame);
  assert.deepEqual(ids(preview.objects), ['inferred', 'first', 'root', 'internal', 'attached-arrow',
    'nested', 'second', 'grouped', 'inferred-loop']);
  assert.deepEqual(ids(projectDiagramFrame(board, nested.id).objects), ['nested', 'second', 'inferred-loop']);
});

test('member objects stay visible by frame membership, with no projection for a missing or replaced frame', () => {
  const image = object('image', 'image', { frameParentId: frame.id });
  const mental = object('mental', 'rect', { frameParentId: frame.id, mindMapParentId: null });
  const locked = object('locked', 'ellipse', { frameParentId: frame.id, locked: true });
  const grouped = object('grouped', 'ellipse', { frameParentId: frame.id, groupId: 'g' });
  const note = object('note', 'sticky', { frameParentId: frame.id });
  const text = object('text', 'text', { frameParentId: frame.id });
  const board = [frame, nested, first, second, outside, image, mental, locked, grouped, note, text];
  const preview = projectDiagramFrame(board, frame.id);

  assert.deepEqual(ids(preview.objects), ids(board).filter(id => id !== outside.id));
  assert.equal(projectDiagramFrame(board, outside.id), null);
  assert.equal(projectDiagramFrame(board.slice(1), frame.id, preview), null);
  assert.equal(projectDiagramFrame([object(frame.id, 'rect'), ...board.slice(1)], frame.id, preview), null);
});

test('unrelated edits on a large board retain the projection by identity', () => {
  const unrelated = Array.from({ length: 10_000 }, (_, i) => object('unrelated-' + i, 'rect'));
  const connector = line('inferred', first.id, second.id);
  const board = [frame, first, nested, second, connector, ...unrelated];
  const before = projectDiagramFrame(board, frame.id);
  const nextBoard = [...board.slice(0, -1), { ...unrelated.at(-1), x: 65 }];
  const same = projectDiagramFrame(nextBoard, frame.id, before);
  assert.equal(same, before);

  const moved = { ...first, x: 50 };
  const changed = projectDiagramFrame([frame, moved, ...nextBoard.slice(2)], frame.id, before);
  assert.notEqual(changed.objects, before.objects);
  assert.equal(changed.objects[1], moved);
  assert.equal(before.objects[1], first);
});
