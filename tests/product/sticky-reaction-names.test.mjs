import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reactionNames } from '../../src/sticky-reaction-names.ts';

const read = (count, mine, names) => reactionNames({ kind: 'approve', count, mine, names }).replaceAll('\u00a0', ' ');

test('une réaction nomme d’abord la personne qui lit, puis les autres, et compte ceux qui manquent', () => {
  assert.equal(read(1, true, []), 'Vous');
  assert.equal(read(1, false, ['Ana']), 'Ana');
  assert.equal(read(3, true, ['Ana', 'Karim']), 'Vous, Ana et Karim');
  assert.equal(read(3, true, ['Ana']), 'Vous, Ana et 1 autre personne');
  assert.equal(read(30, false, Array.from({ length: 20 }, (_, index) => `P${index}`)), 'P0, P1, P2, P3, P4, P5, P6, P7, P8, P9 et 20 autres personnes');
  assert.equal(read(2, false, []), '2 personnes');
  assert.equal(read(1, false, undefined), '1 personne');
});
