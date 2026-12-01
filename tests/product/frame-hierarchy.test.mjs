import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  createFrameHierarchy, frameHierarchyLimits, frameHierarchyRejection, frameHierarchySchema,
  isFrameHierarchyRejection, validateFrameHierarchyArchive,
} from '../../server/frame-hierarchy.mjs';

const frame = (id, fields = {}) => ({ id, type: 'frame', x: 15, y: 20, w: 400, h: 240, ...fields });
const note = (id, fields = {}) => ({ id, type: 'sticky', x: 50, y: 70, w: 100, h: 75, ...fields });
const nested = (object, frameParentId) => ({ ...object, frameParentId });

function fixture(t, objects) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE board_objects (
    board_id TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, created_revision INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (board_id, id)
  ) STRICT, WITHOUT ROWID;`);
  db.exec(frameHierarchySchema);
  db.exec(frameHierarchySchema);
  const row = db.prepare('SELECT payload, deleted, created_revision FROM board_objects WHERE board_id = ? AND id = ?');
  const insert = db.prepare(`INSERT INTO board_objects(board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, ?)
    ON CONFLICT(board_id, id) DO UPDATE SET payload = excluded.payload, deleted = excluded.deleted`);
  const put = (object, boardId = 'workspace', deleted = false) => insert.run(boardId, object.id, JSON.stringify(object), Number(deleted));
  for (const object of objects) put(object);
  return { put, hierarchy: createFrameHierarchy(db, (boardId, id) => row.get(boardId, id)) };
}

const boardId = 'workspace';
const archivedBoardError = { status: 400, code: 'invalid_request' };

function move(objects, dx, dy) {
  return new Map(objects.map(object => [object.id, {
    patch: { x: object.x + dx, y: object.y + dy },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null },
  }]));
}

test('a new or existing child can only name a live unlocked frame on the same board', t => {
  const root = frame('root');
  const blank = note('note');
  const { hierarchy, put } = fixture(t, [root, note('not-a-frame'), frame('locked', { locked: true })]);
  put(frame('elsewhere'), 'separate-workspace');
  put(frame('removed'), boardId, true);
  put(frame('root'), 'separate-workspace', true);

  assert.doesNotThrow(() => hierarchy.assign(boardId, nested(blank, root.id), root.id));
  assert.doesNotThrow(() => hierarchy.assign(boardId, nested(blank, root.id), null));
  for (const invalid of ['not-a-frame', 'elsewhere', 'removed', 'unknown']) {
    assert.throws(() => hierarchy.assign(boardId, nested(blank, invalid), invalid), { code: 'frame_parent_unavailable' });
  }
  assert.throws(() => hierarchy.assign(boardId, blank, 'locked'), { code: 'object_locked' });
  assert.throws(() => hierarchy.assign(boardId, nested({ ...blank, locked: true }, root.id), null), { code: 'object_locked' });
  assert.doesNotThrow(() => hierarchy.assign(boardId, { ...blank, locked: true }, null));
});

test('cycle and deletion checks only traverse current relationships and expose stable rejection codes', t => {
  const root = frame('root');
  const child = nested(frame('child'), root.id);
  const leaf = nested(note('leaf'), child.id);
  const { hierarchy, put } = fixture(t, [root, child, leaf]);
  assert.throws(() => hierarchy.assign(boardId, root, root.id), { code: 'frame_hierarchy_cycle' });
  assert.throws(() => hierarchy.assign(boardId, root, child.id), { code: 'frame_hierarchy_cycle' });
  assert.throws(() => hierarchy.assertCanDelete(boardId, root), { code: 'frame_has_children' });
  assert.throws(() => hierarchy.assertCanDelete(boardId, child), { code: 'frame_has_children' });
  assert.doesNotThrow(() => hierarchy.assertCanDelete(boardId, leaf));
  put(leaf, boardId, true);
  assert.doesNotThrow(() => hierarchy.assertCanDelete(boardId, child));
  put(nested(child, null));
  assert.doesNotThrow(() => hierarchy.assertCanDelete(boardId, root));
  assert.equal(isFrameHierarchyRejection('frame_has_children'), true);
  assert.equal(frameHierarchyRejection('frame_has_children').status, 409);
  assert.equal(frameHierarchyRejection('object_locked'), undefined);
});

test('depth checks the entire moving subtree and includes a terminal non-frame leaf', t => {
  const { depth } = frameHierarchyLimits;
  const stack = Array.from({ length: depth + 1 }, (_, index) => frame(`frame-${index}`, index ? { frameParentId: `frame-${index - 1}` } : {}));
  const moveRoot = frame('move-root');
  const movingLeaf = nested(note('move-leaf'), moveRoot.id);
  const { hierarchy } = fixture(t, [...stack, moveRoot, movingLeaf]);
  assert.doesNotThrow(() => hierarchy.assign(boardId, note('new-leaf'), stack[depth - 1].id));
  assert.throws(() => hierarchy.assign(boardId, note('new-leaf'), stack[depth].id), { code: 'frame_hierarchy_depth' });
  assert.doesNotThrow(() => hierarchy.assign(boardId, moveRoot, stack[depth - 2].id));
  assert.throws(() => hierarchy.assign(boardId, moveRoot, stack[depth - 1].id), { code: 'frame_hierarchy_depth' });
});

test('capacity counts each member once for same-branch reparent and counts the whole incoming subtree', t => {
  const { members } = frameHierarchyLimits;
  const root = frame('root');
  const left = nested(frame('left'), root.id);
  const right = nested(frame('right'), root.id);
  const leaves = Array.from({ length: members - 4 }, (_, index) => nested(note(`leaf-${index}`), left.id));
  const newRoot = frame('elsewhere');
  const { hierarchy, put } = fixture(t, [root, left, right, ...leaves, newRoot, nested(note('elsewhere-child'), newRoot.id)]);
  assert.doesNotThrow(() => hierarchy.assign(boardId, leaves[0], right.id));
  assert.doesNotThrow(() => hierarchy.assign(boardId, note('last-leaf'), right.id));
  assert.throws(() => hierarchy.assign(boardId, newRoot, root.id), { code: 'frame_hierarchy_limit' });
  put(nested(note('last-leaf'), right.id));
  assert.throws(() => hierarchy.assign(boardId, note('overflow'), right.id), { code: 'frame_hierarchy_limit' });
  assert.doesNotThrow(() => hierarchy.assign(boardId, leaves[0], right.id));
});

test('translated branches require one guarded movement of every live descendant, keeping sizes and child links', t => {
  const root = frame('root', { x: 90_000_000, y: -23.75 });
  const child = nested(frame('child', { x: 12.75 }), root.id);
  const sticky = nested(note('note', { y: -41.44 }), child.id);
  const flat = frame('flat');
  const { hierarchy, put } = fixture(t, [root, child, sticky, flat]);
  const changes = move([root, child, sticky], 0.3, 37.661);
  const patch = changes.get(root.id).patch;
  const validate = (batch, target = patch) => hierarchy.validateTranslation(boardId, root, target, batch);
  const incomplete = { code: 'frame_move_incomplete' };
  assert.doesNotThrow(() => validate(changes));
  assert.doesNotThrow(() => hierarchy.validateTranslation(boardId, flat, { x: 70 }));
  assert.doesNotThrow(() => validate(undefined, { x: root.x - 25, w: root.w + 25, y: root.y }));
  assert.throws(() => validate(undefined, { ...patch, w: root.w, h: root.h }), incomplete);

  const omitted = new Map(changes);
  omitted.delete(child.id);
  assert.throws(() => validate(omitted), incomplete);
  for (const invalidOperation of [
    { patch: changes.get(child.id).patch },
    { ...changes.get(child.id), patch: { ...changes.get(child.id).patch, y: 1000 } },
    { ...changes.get(child.id), patch: { ...changes.get(child.id).patch, frameParentId: null } },
    { ...changes.get(child.id), patch: { ...changes.get(child.id).patch, w: child.w + 1 } },
  ]) assert.throws(() => validate(new Map(changes).set(child.id, invalidOperation)), incomplete);

  put({ ...sticky, locked: true });
  assert.throws(() => validate(changes), { code: 'object_locked' });
  put(sticky, boardId, true);
  assert.doesNotThrow(() => hierarchy.validateTranslation(boardId, root, { x: root.x + 2 }, move([root, child], 2, 0)));
});

test('a group crossing the branch boundary must participate without splitting its displacement', t => {
  const root = frame('root');
  const child = nested(note('inside', { groupId: 'side' }), root.id);
  const other = note('outside', { groupId: 'side' });
  const { hierarchy, put } = fixture(t, [root, child, other]);
  put(note('unrelated', { groupId: 'side', locked: true }), 'another-board');
  const validate = changes => hierarchy.validateTranslation(boardId, root, { y: root.y + 20 }, changes);
  const full = move([root, child, other], 0, 20);
  assert.doesNotThrow(() => validate(full));
  assert.throws(() => validate(move([root, child], 0, 20)), { code: 'frame_move_incomplete' });
  assert.throws(() => validate(new Map(full).set(other.id, move([other], 0, 8).get(other.id))), { code: 'frame_move_incomplete' });
  put({ ...other, locked: true });
  assert.throws(() => validate(full), { code: 'object_locked' });
  put(other, boardId, true);
  assert.doesNotThrow(() => validate(move([root, child], 0, 20)));
});

test('full archives validate all links including forward references, disconnected cycles and exact bounds', () => {
  const { depth, members } = frameHierarchyLimits;
  const root = frame('root');
  const child = nested(frame('child'), root.id);
  const leaf = nested(note('leaf'), child.id);
  const source = [leaf, note('flat'), child, root];
  const before = structuredClone(source);
  validateFrameHierarchyArchive(source);
  assert.deepEqual(source, before);
  for (const invalid of [[leaf, root], [nested(leaf, 'flat'), note('flat')], [nested(root, root.id)],
    [root, leaf, nested(child, 'twin'), nested(frame('twin'), child.id)]]) {
    assert.throws(() => validateFrameHierarchyArchive(invalid), archivedBoardError);
  }
  const many = Array.from({ length: members - 1 }, (_, index) => nested(note(`note-${index}`), root.id));
  assert.doesNotThrow(() => validateFrameHierarchyArchive([root, ...many]));
  assert.throws(() => validateFrameHierarchyArchive([...many, root, nested(note('too-many'), root.id)]), archivedBoardError);
  const stack = Array.from({ length: depth }, (_, index) => frame(`frame-${index}`, index ? { frameParentId: `frame-${index - 1}` } : {}));
  assert.doesNotThrow(() => validateFrameHierarchyArchive([...stack, nested(leaf, stack.at(-1).id)]));
  const extra = nested(frame('extra'), stack.at(-1).id);
  assert.throws(() => validateFrameHierarchyArchive([...stack, extra, nested(leaf, extra.id)]), archivedBoardError);
});
