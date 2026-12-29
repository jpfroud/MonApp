import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fillCells, readTableStyle, reorderTableStyle, writeTableStyle } from '../../src/table-style.ts';

const at = (address, y) => ({ x: address * 256 + 1, y });
// Tableau dynamique réglé par une version plus récente : elle range ses réglages à partir de l’adresse 40000.
// Le premier point dit la version du format dans ses quatre derniers bits : 2, que cette version-ci ne connaît pas.
const known = [at(9500, 1), at(9511, 17)], later = [at(40_000, 34), at(40_001, 0x7b2263), at(40_700, 0), at(42_047, 5)];
const kept = points => points.filter(({ x }) => x >= 40_000 * 256);

test('changer un style garde les réglages qu’une version plus récente a rangés dans le tableau', () => {
  const style = readTableStyle([...known, ...later]);
  assert.equal(style.fills.size, 0, 'aucun ne se lit comme un fond');
  const written = writeTableStyle(fillCells(style, { row: 1, column: 1, rows: 1, columns: 1 }, '#aabbcc'));
  assert.deepEqual(kept(written), later);
  assert.equal(readTableStyle(written).fills.get('1:1'), '#aabbcc');
  assert.deepEqual(kept(writeTableStyle(readTableStyle(written))), later, 'ni perdus ni doublés à la lecture suivante');
});

test('ils suivent une ligne ajoutée ou une colonne ajoutée au bout, et partent quand les colonnes changent de rang', () => {
  const style = readTableStyle([...known, ...later]), after = order => kept(writeTableStyle(reorderTableStyle(style, order)));
  assert.deepEqual(after({ rows: [0, null, 1], columns: [0, 1] }), later);
  assert.deepEqual(after({ rows: [0, 1], columns: [0, 1, null] }), later);
  // Rangés par colonne, ils s’appliqueraient à une autre.
  assert.deepEqual(after({ rows: [0, 1], columns: [1, 0] }), []);
  assert.deepEqual(after({ rows: [0, 1], columns: [0, null, 1] }), []);
});

test('un tableau sans réglage plus récent s’écrit comme avant', () => {
  assert.deepEqual(kept(writeTableStyle(readTableStyle(known))), []);
  assert.equal(Object.hasOwn(readTableStyle(known), 'later'), false);
});
