// Les écritures d’un texte se suivent page par page, même quand deux onglets rendent ensemble leurs files.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinChains, textChain, textChains } from '../../src/typing/text-chain.ts';

const write = (id, from, to) => ({ id, kind: 'update', objectId: 'note', patch: { text: to }, expectedText: from });
const ids = chain => chain.map(({ id }) => id).join();

test('deux onglets gardent chacun leur suite', () => {
  const [a1, b1, a2, b2] = [write('a1', 'Base', 'Base A'), write('b1', 'Base', 'Base B'), write('a2', 'Base A', 'Base A2'), write('b2', 'Base B', 'Base B2')];
  assert.equal(ids(textChain([a1, b1, a2, b2], b1)), 'b1,b2');
  assert.equal(ids(textChain([a1, b1, a2, b2], a2)), 'a1,a2');
});

test('un seul onglet reste une seule suite, refus au milieu et retour au départ compris', () => {
  const [one, two, three] = [write('1', 'Base', 'Mot'), write('2', 'Mot', 'Base'), write('3', 'Base', 'Fin')];
  assert.equal(ids(textChain([one, two, three], two)), '1,2,3');
});

test('une écriture seule se reprend seule', () => {
  const lone = write('x', 'Avant', 'Après');
  assert.equal(ids(textChain([], lone)), 'x');
});

test('toutes les suites se réunissent au texte enregistré ; celle qui se contredit revient', () => {
  const writes = [write('a1', 'Base', 'Base A1'), write('b1', 'Base', 'Base B1'), write('a2', 'Base A1', 'Base A1 A2')];
  assert.deepEqual(joinChains(textChains(writes), 'Base C'), { text: 'Base C A1 A2 B1', left: [] });
  assert.deepEqual(joinChains([[write('x', 'Bonjour à tous', 'Bonsoir à tous')]], 'Salut à tous'), { text: 'Salut à tous', left: ['Bonsoir à tous'] });
});

test('sans texte attendu, une écriture continue la suite', () => {
  assert.equal(textChains([write('1', 'Base', 'Mot'), write('2', undefined, 'Autre')]).length, 1);
});
