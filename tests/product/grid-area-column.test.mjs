import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gridAreaInsertionIndex } from '../../src/grid-area.ts';

const note = (id, x, y) => ({ id, type: 'sticky', x, y, w: 160, h: 160 });

test('dans une colonne d’un post-it de large, la hauteur décide de la place, pas le côté', () => {
  const column = { x: 0, y: 0, w: 200 };
  const notes = [note('a', 20, 20), note('b', 20, 204)];
  for (const x of [25, 100, 175]) {
    assert.equal(gridAreaInsertionIndex(notes, { x, y: 60 }, column), 0);
    assert.equal(gridAreaInsertionIndex(notes, { x, y: 150 }, column), 1);
    assert.equal(gridAreaInsertionIndex(notes, { x, y: 250 }, column), 1);
    assert.equal(gridAreaInsertionIndex(notes, { x, y: 350 }, column), 2);
  }
  // Juste sous la dernière carte, la nouvelle vient après elle.
  assert.equal(gridAreaInsertionIndex(notes.slice(0, 1), { x: 30, y: 185 }, column), 1);
});

test('dans une grille large, une rangée se lit toujours de gauche à droite', () => {
  const grid = { x: 0, y: 0, w: 600 };
  const notes = [note('a', 20, 20), note('b', 204, 20)];
  assert.equal(gridAreaInsertionIndex(notes, { x: 40, y: 170 }, grid), 0);
  assert.equal(gridAreaInsertionIndex(notes, { x: 210, y: 30 }, grid), 1);
  assert.equal(gridAreaInsertionIndex(notes, { x: 350, y: 30 }, grid), 2);
});
