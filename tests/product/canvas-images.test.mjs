import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createCanvasImages } from '../../src/canvas-images.ts';

const native = globalThis.Image;
let loads;
beforeEach(() => {
  loads = [];
  globalThis.Image = class { set src(url) { loads.push(url); } };
});
afterEach(() => { globalThis.Image = native; });
const urls = (from, count) => Array.from({ length: count }, (_, index) => 'image-' + (from + index));
function draw(images, list) {
  images.startDrawing();
  return list.map(url => images.get(url, () => {}));
}

test('un tableau de plusieurs centaines d’images ne les recharge pas à chaque dessin', () => {
  const images = createCanvasImages();
  const board = urls(0, 300);
  const first = draw(images, board);
  for (let turn = 0; turn < 5; turn++) assert.deepEqual(draw(images, board), first);
  assert.equal(loads.length, 300);
  // Une image de plus ne fait repartir aucune de celles qui sont affichées.
  for (let turn = 0; turn < 3; turn++) draw(images, ['image-nouvelle', ...board]);
  assert.equal(loads.length, 301);
});

test('les images qui ont quitté l’écran libèrent la mémoire, celles d’un petit tableau restent prêtes', () => {
  const images = createCanvasImages();
  draw(images, urls(0, 100));
  for (let turn = 0; turn < 3; turn++) draw(images, urls(1000, 100));
  draw(images, urls(2000, 1));
  loads = [];
  draw(images, urls(1000, 100));
  assert.equal(loads.length, 0, 'le dessin précédent les montrait encore');
  draw(images, urls(0, 1));
  assert.equal(loads.length, 1, 'celles d’avant sont parties');

  // Une image nouvelle ne prend que la place d’une ancienne : revenir en arrière en recharge le moins possible.
  const visited = createCanvasImages();
  for (const from of [0, 40]) for (let turn = 0; turn < 3; turn++) draw(visited, urls(from, 40));
  for (let turn = 0; turn < 3; turn++) draw(visited, urls(40, 41));
  loads = [];
  draw(visited, urls(17, 23));
  assert.equal(loads.length, 0);
  draw(visited, urls(0, 17));
  assert.equal(loads.length, 17);

  // Une image toujours à l’écran n’empêche pas les autres de partir.
  const kept = createCanvasImages();
  for (let view = 0; view < 5; view++) draw(kept, ['image-fond', ...urls(view * 40, 40)]);
  loads = [];
  draw(kept, urls(0, 1));
  assert.equal(loads.length, 1);

  const small = createCanvasImages();
  draw(small, urls(0, 20));
  for (let turn = 0; turn < 5; turn++) draw(small, urls(100, 20));
  loads = [];
  draw(small, urls(0, 20));
  assert.equal(loads.length, 0);
});
