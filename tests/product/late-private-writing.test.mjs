import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writesLate } from '../../server/private-writing.mjs';

const update = (patch, more) => ({ id: 'a', kind: 'update', objectId: 'b', patch, ...more });

test('seul un texte nouveau, écrit pendant la manche, revient à son auteur', () => {
  assert.equal(writesLate({ type: 'op', op: update({ text: 'secret' }, { expectedText: '' }) }), true);
  assert.equal(writesLate({ type: 'op-document-merge', op: update({ text: 'secret' }, { expectedText: 'avant' }) }), true);
  assert.equal(writesLate({ type: 'op-batch-area', operations: [update({ x: 3 }), update({ linkUrl: 'https://example.test' })] }), true);
  assert.equal(writesLate({ type: 'op-rich-cell', op: {} }), true);
  // Un fond de cellule joint le contenu que sa page a lu.
  assert.equal(writesLate({ type: 'op', op: update({ text: 'lu', points: [] }, { expectedText: 'lu' }) }), false);
  assert.equal(writesLate({ type: 'op', op: update({ x: 1, text: '' }, { expectedText: 'lu' }) }), false);
  assert.equal(writesLate({ type: 'op', op: { id: 'a', kind: 'delete', objectId: 'b' } }), false);
  for (const op of [undefined, null, 'a', {}]) assert.equal(writesLate({ type: 'op', op }), false);
});
