import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followingNotes, nextStickyPlace } from '../../src/sticky-appearance.ts';

const note = (id, x, y, rest = {}) => ({ id, type: 'sticky', x, y, w: 168, h: 168, ...rest });
// Une colonne du modèle « Bilan d’équipe » : trois notes de front, une rangée libre dessous ; la colonne suivante à droite.
const area = { id: 'zone', type: 'frame', x: 0, y: 0, w: 600, h: 476 };
const next = { id: 'voisine', type: 'frame', x: 640, y: 0, w: 600, h: 476 };
const row = [note('a', 32, 84), note('b', 216, 84), note('c', 400, 84)];
const across = [note('d', 672, 84), note('e', 856, 84), note('f', 1040, 84)];
const scene = [area, next, ...row, ...across];

test('une rangée pleine continue dessous, à son début, dans la même zone', () => {
  assert.deepEqual(nextStickyPlace(row[1], scene, area), { x: 32, y: 276 });
  const second = note('g', 32, 276);
  assert.deepEqual(nextStickyPlace(second, [...scene, second], area), { x: 224, y: 276 });
  // Une note déjà écrite dessous repousse la suivante, sans être couverte.
  assert.deepEqual(nextStickyPlace(row[2], [...scene, second], area), { x: 224, y: 276 });
});

test('la place à droite l’emporte tant qu’elle tient dans la zone', () => {
  assert.deepEqual(nextStickyPlace(row[0], [area, row[0]], area), { x: 224, y: 84 });
});

test('la note suivante ne couvre pas une grille posée dans la zone', () => {
  const grid = { id: 'grille', type: 'frame', x: 20, y: 270, w: 560, h: 190, gridArea: { version: 1, noteIds: [] } };
  assert.deepEqual(nextStickyPlace(row[1], [...scene, grid], area), { x: 1232, y: 84 });
  const tall = { ...area, h: 700 };
  assert.deepEqual(nextStickyPlace(row[1], [...scene, grid], tall), { x: 32, y: 468 });
});

test('zone pleine, note hors de la zone ou sans zone : la suivante reste à droite', () => {
  const low = { ...area, h: 300 };
  assert.deepEqual(nextStickyPlace(row[1], scene, low), { x: 1232, y: 84 });
  assert.deepEqual(nextStickyPlace(row[1], scene), { x: 1232, y: 84 });
  const out = note('h', 560, 84);
  assert.deepEqual(nextStickyPlace(out, [area, out], area), { x: 752, y: 84 });
});

test('le post-it suivant se lit dans l’ordre de la grille, ou dans la rangée puis celle du dessous', () => {
  const inside = notes => notes.map(note => ({ ...note, frameParentId: area.id }));
  const lower = inside([note('i', 216, 276), note('h', 32, 276)]);
  const all = [area, next, ...inside(row), ...lower, ...across];
  const after = id => followingNotes(all.find(object => object.id === id), all, area).map(object => object.id);
  assert.deepEqual(after('a'), ['b', 'c']);
  assert.deepEqual(after('c'), ['h', 'i']);
  assert.deepEqual(after('i'), []);
  const grid = { ...area, gridArea: { version: 1, noteIds: ['c', 'a', 'manquante', 'b'] } };
  assert.deepEqual(followingNotes(row[2], [grid, ...row], grid).map(object => object.id), ['a', 'b']);
});
