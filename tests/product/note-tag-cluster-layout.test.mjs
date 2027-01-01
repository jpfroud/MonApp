import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planNoteTagClusters as planNoteTagClustersSpoken } from '../../server/note-tag-cluster-layout.mjs';
import { withPageLanguage } from '../../server/board-words.mjs';

// Comme une page en français.
const planNoteTagClusters = (...given) => withPageLanguage('fr', () => planNoteTagClustersSpoken(...given));

const requestId = 'tag-cluster-proof-01';
const sticky = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 110, h: 80, ...fields });
const plan = (notes, id = requestId) => planNoteTagClusters(notes, { requestId: id });
const invalid = { status: 400, code: 'invalid_request' };

test('uses canonical tag order and preserves the original once per note across permutations', () => {
  const notes = [sticky('first', { x: -16.5, y: 88, w: 104.5, h: 90, tags: ['Zèbre', ' E\u0301quipe '] }),
    sticky('second', { x: 400, h: 155, tags: ['éQUIPE', 'Équipe'] }), sticky('unlabelled', { x: 590, y: -100, tags: [] }),
    sticky('fourth', { x: 53, y: 84, w: 142, tags: ['zèbre', 'Agir'], text: 'Idée à conserver' })];
  const before = structuredClone(notes);
  const result = plan(notes);
  assert.deepEqual(result, plan([...notes].reverse().map(note => ({ ...note, tags: [...note.tags].reverse() }))));
  assert.deepEqual(notes, before);
  assert.deepEqual(result.groups.map(({ tag, frame, originalCount, copyCount }) => ({ tag, title: frame.text, originalCount, copyCount })), [
    { tag: 'agir', title: 'Agir', originalCount: 1, copyCount: 0 },
    { tag: 'zèbre', title: 'Zèbre', originalCount: 1, copyCount: 1 },
    { tag: 'équipe', title: 'Équipe', originalCount: 1, copyCount: 1 },
    { tag: null, title: 'Sans étiquette', originalCount: 1, copyCount: 0 },
  ]);
  assert.deepEqual(result.notes.map(({ id }) => id), ['fourth', 'first', 'second', 'unlabelled']);
  assert.deepEqual(result.copies.map(({ sourceId, parentId }) => [sourceId, parentId]), [
    ['fourth', result.groups[1].frame.id], ['first', result.groups[2].frame.id],
  ]);
  const frames = result.groups.map(group => group.frame);
  for (const [index, frame] of frames.entries()) {
    assert.match(frame.id, /^tag-cluster-[0-9a-f]{64}$/u);
    assert.equal(frame.type, 'frame');
    assert.equal(frame.frameParentId, undefined);
    for (const peer of frames.slice(index + 1)) {
      assert.ok(frame.x + frame.w < peer.x || peer.x + peer.w < frame.x || frame.y + frame.h < peer.y || peer.y + peer.h < frame.y);
    }
    const members = [...result.notes, ...result.copies].filter(item => item.parentId === frame.id);
    assert.equal(members.length, result.groups[index].originalCount + result.groups[index].copyCount);
    for (const item of members) {
      const original = notes.find(note => note.id === (item.sourceId ?? item.id));
      assert.ok(item.x > frame.x && item.y > frame.y && item.x + original.w < frame.x + frame.w && item.y + original.h < frame.y + frame.h);
      if (!item.sourceId) assert.deepEqual(item.before, { x: original.x, y: original.y, parentId: null });
    }
  }
  for (const copy of result.copies) {
    assert.match(copy.id, /^tag-cluster-copy-[0-9a-f]{64}$/u);
    assert.deepEqual(Object.keys(copy).sort(), ['id', 'parentId', 'sourceId', 'x', 'y']);
  }
  const ids = [...frames, ...result.copies, ...result.notes].map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  const anotherIntent = plan(notes, 'tag-cluster-proof-02');
  assert.ok([...anotherIntent.groups.map(group => group.frame), ...anotherIntent.copies].every(({ id }) => !ids.includes(id)));
});

test('distinguishes an untagged group from a real similarly named tag and keeps older labels', () => {
  const notes = [sticky('empty'), sticky('named', { tags: ['Sans étiquette'] }), sticky('icon', { tags: ['✨'] })];
  const { groups, copies, notes: placed } = plan(notes);
  assert.deepEqual(groups.map(({ tag }) => tag), ['sans étiquette', '✨', null]);
  assert.equal(groups[2].frame.text, 'Sans étiquette');
  assert.equal(placed.length, 3);
  assert.deepEqual(copies, []);
  assert.equal(plan([sticky('first'), sticky('second', { tags: [] })]).groups[0].tag, null);
});

test('bounds distinct tags, actual copies and total operations', () => {
  const tagged = Array.from({ length: 8 }, (_, index) => sticky(`tag-${index}`, { tags: [`Étiquette ${index}`] }));
  assert.equal(plan([...tagged, sticky('empty')]).groups.length, 9);
  assert.throws(() => plan([...tagged, sticky('ninth', { tags: ['Autre'] })]), /8 étiquettes distinctes/u);
  const sized = Array.from({ length: 197 }, (_, index) => sticky(`note-${index}`, { x: index * 3, y: index,
    tags: index === 0 ? ['Alpha', 'Beta', 'alpha'] : ['Alpha'] }));
  const largest = plan(sized);
  assert.equal(largest.copies.length, 1);
  assert.equal(largest.groups.length + largest.notes.length + largest.copies.length, 200);
  assert.throws(() => plan([...sized, sticky('one-too-many', { tags: ['Beta'] })]), /200 opérations/u);
  assert.throws(() => plan([sticky('one'), sticky('two', { tags: Array.from({ length: 9 }, (_, index) => `Tag ${index}`) })]), invalid);
});

test('rejects locked, grouped, malformed and colliding source notes', () => {
  const first = sticky('one', { tags: ['Alpha', 'Beta'] });
  const second = sticky('two', { tags: ['Gamma'] });
  const baseline = plan([first, second]);
  for (const note of [{ ...second, type: 'rect' }, { ...second, groupId: 'group' },
    { ...second, tags: ['ligne\nsuivante'] }, { ...second, tags: null }, { ...second, w: Infinity }, { ...second, id: first.id },
    { ...second, id: baseline.groups[0].frame.id }, { ...second, id: baseline.copies[0].id }]) {
    assert.throws(() => plan([first, note]), invalid);
  }
  assert.throws(() => plan([first, { ...second, locked: true }]), { status: 409, code: 'object_locked' });
});

test('rejects frames whose dimensions or board-edge coordinates do not fit', () => {
  const note = sticky('middle', { tags: ['Alpha'] });
  const oversized = sticky('large', { w: 1e6, tags: ['Beta'] });
  assert.throws(() => plan([note, oversized]), /dépasse les limites du tableau/u);
  const edge = sticky('edge', { x: 1e8 - 10, tags: ['Beta'] });
  assert.throws(() => plan([{ ...note, x: 1e8 - 100 }, edge]), /dépasse les limites du tableau/u);
});
