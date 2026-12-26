import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heldFrameOrder } from '../../src/frame-order.ts';

const area = (id, x, y, w, h, fields) => ({ id, type: 'frame', text: id, x, y, w, h, ...fields });
const held = (objects, id, direction) => heldFrameOrder(objects, new Set([id]), direction);

test('an order command says when a surrounded area or a grid stays in front', () => {
  const small = area('petite', 50, 50, 100, 100, { locked: true });
  const large = area('grande', 0, 0, 400, 400, { layer: 9 });
  assert.match(held([small, large], 'grande', 1), /restent devant/u);
  assert.match(held([{ ...small, layer: -9 }, large], 'petite', -1), /reste devant/u);
  // La commande a son effet : rien à dire.
  assert.equal(held([small, large], 'grande', -1), undefined);
  assert.equal(held([small, area('voisine', 100, 100, 400, 400, { layer: 9 })], 'voisine', 1), undefined);
  assert.equal(held([small, area('loin', 900, 0, 400, 400)], 'loin', 1), undefined);
  // Le contenu d’une zone reste dans sa zone : c’est attendu.
  assert.equal(held([{ ...small, frameParentId: 'grande' }, large], 'grande', 1), undefined);
  const grid = area('grille', 300, 300, 400, 400, { gridArea: { version: 1, noteIds: [] } });
  assert.match(held([grid, large], 'grande', 1), /zones en grille/u);
  assert.equal(held([large, { id: 'note', type: 'sticky', x: 0, y: 0, w: 9, h: 9 }], 'note', 1), undefined);
});
