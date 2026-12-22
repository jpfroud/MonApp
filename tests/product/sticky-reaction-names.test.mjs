import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reactionNameParts } from '../../src/sticky-reaction-names.ts';

const parts = (count, mine, names) => reactionNameParts({ kind: 'approve', count, mine, names });
const read = (...reaction) => parts(...reaction).map(({ text }) => text).join('').replaceAll('\u00a0', ' ');

test('une réaction nomme d’abord la personne qui lit, puis les autres, et compte ceux qui manquent', () => {
  assert.equal(read(1, true, []), 'Vous');
  assert.equal(read(1, false, ['Ana']), 'Ana');
  assert.equal(read(3, true, ['Ana', 'Karim']), 'Vous, Ana et Karim');
  assert.equal(read(3, true, ['Ana']), 'Vous, Ana et 1 autre personne');
  assert.equal(read(30, false, Array.from({ length: 20 }, (_, index) => `P${index}`)), 'P0, P1, P2, P3, P4, P5, P6, P7, P8, P9 et 20 autres personnes');
  assert.equal(read(2, false, []), '2 personnes');
  assert.equal(read(1, false, undefined), '1 personne');
});

test('seuls les noms des autres sont isolés de la phrase', () => {
  const inverse = '\u202eKarim';
  assert.deepEqual(parts(4, true, [inverse, 'Ana']).filter(({ person }) => person).map(({ text }) => text), [inverse, 'Ana']);
  assert.deepEqual(parts(3, false, []).filter(({ person }) => person), []);
});
