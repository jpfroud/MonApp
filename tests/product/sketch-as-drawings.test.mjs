import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strokesAsDrawings } from '../../src/sticky-sketch.ts';

const note = { id: 'note', type: 'sticky', text: '', x: 100, y: 200, w: 200, h: 100, color: '#f4d284' };
const world = ({ x, y, points }) => points.map(point => [Math.round(x + point.x), Math.round(y + point.y)]);
const before = [[[0, 0], [500, 500]]];

test('seuls les traits ajoutés deviennent des dessins, à la place où ils se voyaient', () => {
  const drawings = strokesAsDrawings(note, before, [...before, [[250, 500], [750, 500], [750, 1000]], [[500, 500]]]);
  assert.equal(drawings.length, 2);
  assert.ok(drawings.every(({ type, color, strokeWidth }) => type === 'pen' && /^#/u.test(color) && strokeWidth >= 1));
  assert.deepEqual(world(drawings[0]), [[150, 250], [250, 250], [250, 300]]);
  assert.equal(drawings[1].points.length, 2, 'un simple point reste un tracé');
  assert.deepEqual(strokesAsDrawings(note, before, before), []);
  assert.deepEqual(strokesAsDrawings(note, before, []), [], 'effacer n’ajoute aucun trait');
});

test('sur un post-it tourné, les traits tournent avec lui', () => {
  const [drawing] = strokesAsDrawings({ ...note, rotation: 90, rotationActive: true }, [], [[[0, 500], [1000, 500]]]);
  // Le milieu gauche passe en haut, le milieu droit en bas.
  assert.deepEqual(world(drawing), [[200, 150], [200, 350]]);
});
