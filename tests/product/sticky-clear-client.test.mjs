import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  stickyClearFits, stickyClearIntent, stickyClearMessage, stickyClearOperations,
} from '../../src/sticky-clear.ts';

const note = { id: 'a', type: 'sticky', text: 'Atelier 🟡', tags: ['À lire'], linkUrl: 'https://example.test/', w: 140, h: 140 };
const empty = { id: 'b', type: 'sticky', w: 140, h: 140 };
function intent(selection, board = selection, formats = new Map()) {
  return stickyClearIntent(selection, new Map(board.map(item => [item.id, item])), formats, 'tableau', 3);
}

test('le vidage exige une sélection courante de post-it visibles et des groupes entiers', () => {
  const members = [note, empty].map(item => ({ ...item, groupId: 'atelier' }));
  assert.ok(intent(members));
  assert.equal(intent([members[0]], members), undefined);
  assert.equal(intent([note], [{ ...note }]), undefined);
  assert.equal(intent([note, note]), undefined);
  assert.equal(intent([empty]), undefined);
  assert.equal(intent([]), undefined);
  for (const patch of [{ type: 'text' }, { locked: true }, { opacity: 0 }, { w: 0 }, { h: 0 }]) {
    assert.equal(intent([note, { ...empty, ...patch }]), undefined);
  }
  const many = Array.from({ length: 201 }, (_, index) => ({ ...note, id: String(index) }));
  assert.ok(intent(many.slice(1)));
  assert.equal(intent(many), undefined);
});

test('la garde conserve les contenus et l’ordre des objets sans envoyer leur géométrie', () => {
  const format = { ranges: [{ start: 0, end: 2, bold: true }] };
  const clear = intent([empty, note], [note, empty], new Map([[note.id, format]]));
  const operations = stickyClearOperations(clear);
  assert.deepEqual(operations.map(op => op.objectId), ['b', 'a']);
  for (const op of operations) {
    assert.equal(op.kind, 'update');
    assert.deepEqual(op.patch, { text: '', tags: [], linkUrl: null });
  }
  const { text, tags, linkUrl } = note;
  assert.deepEqual(clear.guard, { direction: 'clear', observedRevision: 3, items: [
    { objectId: 'b', text: '', tags: [], linkUrl: null, textFormat: null },
    { objectId: 'a', text, tags, linkUrl, textFormat: format },
  ] });
  const restore = { ...clear, guard: { ...clear.guard, direction: 'restore' } };
  const inverse = stickyClearOperations(restore);
  assert.deepEqual(inverse.map(op => op.patch), [{ text: '', tags: [], linkUrl: null }, { text, tags, linkUrl }]);
  assert.notEqual(operations[0].id, inverse[0].id);
  assert.equal(clear.guard.direction, 'clear');
});

test('le budget inclut la restauration en UTF-8 et la révision maximale avant de vider', () => {
  const clear = intent([note]);
  const id = crypto.randomUUID();
  const restore = { ...clear, guard: { ...clear.guard, direction: 'restore', observedRevision: Number.MAX_SAFE_INTEGER } };
  const bytes = action => Buffer.byteLength(stickyClearMessage(id, stickyClearOperations(action), action));
  const max = bytes(restore);
  assert.ok(bytes(clear) < max);
  assert.equal(stickyClearFits(id, clear, bytes(clear)), false);
  assert.equal(stickyClearFits(id, clear, max - 1), false);
  assert.equal(stickyClearFits(id, clear, max), true);
  assert.equal(stickyClearFits(id, restore, max), true);
});
