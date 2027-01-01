import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { planNoteAuthorClusters as planNoteAuthorClustersSpoken } from '../../server/note-author-cluster-layout.mjs';
import { withPageLanguage } from '../../server/board-words.mjs';

// Comme une page en français.
const planNoteAuthorClusters = (...given) => withPageLanguage('fr', () => planNoteAuthorClustersSpoken(...given));

const requestId = 'author-cluster-recipe';
const sticky = (id, fields = {}) => ({ id, type: 'sticky', x: 10, y: 12, w: 110, h: 80, ...fields });
const author = (key, name) => ({ kind: 'active', key, name });
const plan = (notes, attributions, options = {}) => planNoteAuthorClusters(notes, attributions, { requestId, ...options });
const invalid = { status: 400, code: 'invalid_request' };

test('separates active homonyms and groups anonymous and unknown notes without exposing account keys', () => {
  const notes = [sticky('a', { x: 300, y: 80 }), sticky('b', { x: -22.5 }), sticky('c', { x: 299, y: 7, w: 218 }),
    sticky('d', { y: -200 }), sticky('e', { x: -87, h: 92 }), sticky('f'), sticky('g'), sticky('h')];
  const attributions = new Map([['a', author('private-member-2', 'Camille')], ['b', author('private-member-1', 'Camille')],
    ['c', author('private-member-2', 'Camille')], ['d', author('private-member-3', 'Zoé')], ['e', { kind: 'anonymous' }],
    ['f', { kind: 'anonymous', name: 'Identité du brouillon' }], ['g', { kind: 'unknown', name: 'Nom d’un ancien membre' }]]);
  const before = structuredClone(notes);
  const result = plan(notes, attributions);
  assert.deepEqual(result, plan([...notes].reverse(), new Map([...attributions].reverse())));
  assert.deepEqual(notes, before);
  assert.deepEqual(result.groups.map(({ frame, ...group }) => ({ ...group, title: frame.text })), [
    { kind: 'active', displayName: 'Camille', noteCount: 1, title: 'Auteur 1' },
    { kind: 'active', displayName: 'Camille', noteCount: 2, title: 'Auteur 2' },
    { kind: 'active', displayName: 'Zoé', noteCount: 1, title: 'Auteur 3' },
    { kind: 'anonymous', noteCount: 2, title: 'Contributions anonymes' },
    { kind: 'unknown', noteCount: 2, title: 'Attribution indisponible' },
  ]);
  const encoded = JSON.stringify(result);
  assert.doesNotMatch(encoded, /private-member-|Identité du brouillon|Nom d’un ancien membre/u);
  assert.deepEqual(result.copies, []);
  assert.deepEqual(result.notes.map(note => note.id).sort(), notes.map(note => note.id).sort());
  assert.equal(result.notes.find(note => note.id === 'b').parentId, result.groups[0].frame.id);
  assert.equal(result.notes.find(note => note.id === 'a').parentId, result.groups[1].frame.id);
  for (const [ordinal, group] of result.groups.entries()) {
    const expected = createHash('sha256').update(JSON.stringify([requestId, ordinal])).digest('hex');
    const frame = group.frame;
    assert.equal(frame.id, `author-cluster-${expected}`);
    assert.equal(frame.type, 'frame');
    assert.equal(frame.frameParentId, undefined);
    for (const { frame: peer } of result.groups.slice(ordinal + 1)) {
      assert.ok(frame.x + frame.w < peer.x || peer.x + peer.w < frame.x || frame.y + frame.h < peer.y || peer.y + peer.h < frame.y);
    }
    const placements = result.notes.filter(note => note.parentId === frame.id);
    assert.equal(placements.length, group.noteCount);
    for (const placement of placements) {
      const source = notes.find(note => note.id === placement.id);
      assert.deepEqual(placement.before, { x: source.x, y: source.y, parentId: null });
      assert.ok(placement.x > frame.x && placement.y > frame.y && placement.x + source.w < frame.x + frame.w && placement.y + source.h < frame.y + frame.h);
    }
  }
});

test('publishes displayed names only through opt-in and keeps homonym titles distinct from literal names', () => {
  const notes = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => sticky(id));
  const attributions = new Map([['a', author('id-1', 'Camille')], ['b', author('id-2', 'camille')],
    ['c', author('id-3', 'Camille · 1')], ['d', author('id-4', 'Contributions anonymes')], ['e', { kind: 'anonymous' }]]);
  const neutral = plan(notes, attributions, { publishNames: false });
  const named = plan(notes, attributions, { publishNames: true });
  assert.deepEqual(neutral.groups.map(({ frame }) => frame.text), ['Auteur 1', 'Auteur 2', 'Auteur 3', 'Auteur 4', 'Contributions anonymes', 'Attribution indisponible']);
  assert.deepEqual(named.groups.map(({ frame }) => frame.text), ['Camille · 2', 'camille · 3', 'Camille · 1',
    'Contributions anonymes · 1', 'Contributions anonymes', 'Attribution indisponible']);
  assert.deepEqual(named.groups.map(({ frame }) => frame.id), neutral.groups.map(({ frame }) => frame.id));
  assert.deepEqual(named.notes, neutral.notes);
  assert.throws(() => plan(notes, attributions, { publishNames: 'true' }), invalid);
});

test('uses the operation budget without an additional author cap', () => {
  const notes = Array.from({ length: 100 }, (_, index) => sticky(`note-${index}`, { x: index, y: index }));
  const attributions = new Map(notes.map(({ id }, index) => [id, author(`author-${index}`, `Auteur de recette ${index}`)]));
  const atLimit = plan(notes, attributions);
  assert.equal(atLimit.groups.length, 100);
  assert.equal(atLimit.groups.length + atLimit.notes.length, 200);
  assert.throws(() => plan([...notes, sticky('another')], attributions), /200 opérations/u);

  const untracked = Array.from({ length: 199 }, (_, index) => sticky(`unknown-${index}`));
  const oneGroup = plan(untracked, new Map());
  assert.deepEqual(oneGroup.groups.map(({ kind, noteCount }) => [kind, noteCount]), [['unknown', 199]]);
  assert.throws(() => plan([...untracked, sticky('excess')], new Map()), /2 et 199 post-it/u);
});

test('rejects colliding ids, non-root notes, invalid attribution and unrepresentable placement', () => {
  const a = sticky('one');
  const b = sticky('two');
  const missing = new Map();
  const collision = plan([a, b], missing).groups[0].frame.id;
  assert.deepEqual(plan([a, { ...b, frameParentId: 'zone' }], missing).notes.map(note => note.before.parentId), [null, 'zone']);
  for (const candidate of [{ ...b, type: 'rect' }, { ...b, groupId: 'other-group' },
    { ...b, id: a.id }, { ...b, id: collision }, { ...b, w: 1e6 }]) {
    assert.throws(() => plan([a, candidate], missing), invalid);
  }
  assert.throws(() => plan([a, { ...b, locked: true }], missing), { status: 409, code: 'object_locked' });
  assert.throws(() => plan([a, b], {}), invalid);
  assert.throws(() => plan([a, b], new Map([['one', { kind: 'private' }]])), invalid);
  assert.throws(() => plan([a, b], new Map([['one', author('member-a', 'x'.repeat(101))]])), invalid);
  assert.throws(() => plan([{ ...a, x: 1e8 - 100 }, { ...b, x: 1e8 - 10 }], missing), /dépasse les limites du tableau/u);
});
