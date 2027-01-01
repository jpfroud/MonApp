import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { planNoteKeywordClusters as planNoteKeywordClustersSpoken } from '../../server/note-keyword-cluster-layout.mjs';
import { withPageLanguage } from '../../server/board-words.mjs';

// Comme une page en français.
const planNoteKeywordClusters = (...given) => withPageLanguage('fr', () => planNoteKeywordClustersSpoken(...given));

const requestId = 'keyword-cluster-recipe';
const sticky = (id, text, fields = {}) => ({ id, type: 'sticky', x: 10, y: 12, w: 110, h: 80, text, ...fields });
const plan = (notes, id = requestId) => planNoteKeywordClusters(notes, { requestId: id });
const invalid = { status: 400, code: 'invalid_request' };

test('groups shared NFC keywords and returns unmatched notes without repeating their text', () => {
  const notes = [sticky('a', 'Le RE\u0301SEAU est stable', { x: -151, y: 75.25 }), sticky('b', 'réseau, vérification', { x: 120.5, y: -10 }),
    sticky('c', 'The réseau and latency', { x: 226, y: 92, w: 156 }), sticky('d', 'Le budget de la salle', { y: 480, h: 176 }),
    sticky('e', 'Budget et coûts', { x: -12.25, y: 220 }), sticky('f', 'Le et la pour'), sticky('g', 'the and of a'),
    sticky('h', 'reseau confidentiel', { y: 160, w: 210 })];
  const original = structuredClone(notes);
  const result = plan(notes);
  assert.deepEqual(result, plan([...notes].reverse()));
  assert.deepEqual(notes, original);
  assert.deepEqual(result.groups.map(({ keyword, noteCount, frame }) => [keyword, noteCount, frame.text]), [
    ['réseau', 3, 'réseau'], ['budget', 2, 'budget'], [null, 3, 'Aucun mot-clé commun'],
  ]);
  assert.doesNotMatch(JSON.stringify(result), /vérification|confidentiel|latency|coûts/u);
  assert.deepEqual(result.copies, []);
  assert.deepEqual(result.notes.map(note => note.id).sort(), notes.map(note => note.id).sort());
  for (const [ordinal, { frame, noteCount }] of result.groups.entries()) {
    assert.equal(frame.id, `keyword-cluster-${createHash('sha256').update(JSON.stringify([requestId, ordinal])).digest('hex')}`);
    for (const next of result.groups.slice(ordinal + 1).map(item => item.frame)) {
      assert.ok(frame.x + frame.w < next.x || next.x + next.w < frame.x || frame.y + frame.h < next.y || next.y + next.h < frame.y);
    }
    const placements = result.notes.filter(note => note.parentId === frame.id);
    assert.equal(placements.length, noteCount);
    for (const placed of placements) {
      const source = notes.find(note => note.id === placed.id);
      assert.deepEqual(placed.before, { x: source.x, y: source.y, parentId: null });
      assert.ok(placed.x > frame.x && placed.y > frame.y && placed.x + source.w < frame.x + frame.w && placed.y + source.h < frame.y + frame.h);
    }
  }
  const newIntent = plan(notes, 'keyword-cluster-next');
  assert.ok(newIntent.groups.every(({ frame }) => !result.groups.some(group => group.frame.id === frame.id)));
});

test('counts distinct notes, prioritizes greater initial support and resolves ties by keyword', () => {
  const notes = [sticky('a', 'alpha alpha beta'), sticky('b', 'alpha'), sticky('c', 'gamma beta'),
    sticky('d', 'beta delta'), sticky('e', 'gamma'), sticky('f', 'unique unique unique')];
  const { groups, notes: placed } = plan(notes);
  assert.deepEqual(groups.map(({ keyword, noteCount }) => [keyword, noteCount]), [['beta', 3], [null, 3]]);
  assert.deepEqual(placed.filter(item => item.parentId === groups[0].frame.id).map(({ id }) => id), ['a', 'c', 'd']);
  assert.deepEqual(placed.filter(item => item.parentId === groups[1].frame.id).map(({ id }) => id), ['b', 'e', 'f']);

  const tie = plan([sticky('w', 'delta'), sticky('x', 'delta alpha'), sticky('y', 'alpha')]);
  assert.deepEqual(tie.groups.map(({ keyword, noteCount }) => [keyword, noteCount]), [['alpha', 2], [null, 1]]);
});

test('preserves terms outside French and English without folding accents away', () => {
  const notes = [sticky('a', 'Учёт: A'), sticky('b', 'учёт - X'), sticky('c', 'مشروع، بيانات'), sticky('d', 'مشروع؛ صباح'),
    sticky('e', '项目。需求'), sticky('f', '项目、图形'), sticky('g', '2026 fin'), sticky('h', '2026 start'), sticky('i', 'été'), sticky('j', 'ete')];
  assert.deepEqual(plan(notes).groups.map(({ keyword }) => keyword), ['2026', 'учёт', 'مشروع', '项目', null]);
});

test('scans the whole supported text, including terms after a long unbroken token', () => {
  const tail = ' réseau';
  const text = 'z'.repeat(8192 - tail.length) + tail;
  const notes = Array.from({ length: 199 }, (_, index) => sticky(`note-${index}`, text, { x: index * 3, y: 20 + index }));
  const result = plan(notes);
  assert.deepEqual(result.groups.map(({ keyword, noteCount }) => [keyword, noteCount]), [['réseau', 199]]);
  assert.equal(result.groups.length + result.notes.length, 200);
  assert.equal(plan([sticky('a', 'z'.repeat(65)), sticky('b', 'z'.repeat(65))]).groups[0].keyword, null);
  assert.equal(plan([sticky('a', 'z'.repeat(64)), sticky('b', 'z'.repeat(64))]).groups[0].keyword.length, 64);
});

test('enforces the combined budget and rejects invalid, locked or colliding notes', () => {
  const paired = Array.from({ length: 132 }, (_, index) => sticky(`pair-${index}`, `theme${Math.floor(index / 2)}`, { x: index }));
  const atLimit = plan([...paired, sticky('no-theme', '')]);
  assert.equal(atLimit.groups.length + atLimit.notes.length, 200);
  assert.throws(() => plan([...paired, sticky('last-a', 'final'), sticky('last-b', 'final')]), /200 opérations/u);
  const a = sticky('one', 'alpha');
  const b = sticky('two', 'alpha');
  const frameId = plan([a, b]).groups[0].frame.id;
  for (const invalidNote of [{ ...b, type: 'rect' }, { ...b, groupId: 'group' },
    { ...b, id: a.id }, { ...b, id: frameId }, { ...b, text: 'x'.repeat(8193) }, { ...b, text: null }, { ...b, w: 1e6 }]) {
    assert.throws(() => plan([a, invalidNote]), invalid);
  }
  assert.throws(() => plan([a, { ...b, locked: true }]), { status: 409, code: 'object_locked' });
});
