import assert from 'node:assert/strict';
import test from 'node:test';
import { freePlace } from '../../src/free-place.ts';

const box = (x, y, w = 100, h = 100) => ({ x, y, w, h });
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('une place vide reste celle demandée, même tout près d’un voisin', () => {
  assert.deepEqual(freePlace(box(0, 0), []), { x: 0, y: 0 });
  assert.deepEqual(freePlace(box(0, 0), [box(104, 0)]), { x: 0, y: 0 });
});

test('des ajouts répétés se rangent côte à côte, dans la vue', () => {
  const view = box(-400, -300, 900, 700);
  const taken = [];
  for (let index = 0; index < 20; index++) {
    const place = { ...box(0, 0), ...freePlace(box(0, 0), taken, { view }) };
    assert.ok(!taken.some(other => overlaps(other, place)), `ajout ${index}`);
    assert.ok(place.x >= view.x && place.y >= view.y && place.x + 100 <= view.x + view.w && place.y + 100 <= view.y + view.h, `ajout ${index}`);
    taken.push(place);
  }
});

test('la zone où l’on ajoute passe avant la vue, et la vue avant le reste', () => {
  const zone = box(0, 0, 400, 130);
  const view = box(-300, -300, 1000, 1000);
  assert.deepEqual(freePlace(box(150, 10), [box(100, 10, 170, 100)], { view, zone }), { x: 294, y: 10 });
  const full = [box(-20, -20, 440, 170)];
  const beside = freePlace(box(150, 10), full, { view, zone });
  assert.ok(beside.y === -144 || beside.y === 174);
  const outside = freePlace(box(150, 10), [view], { view });
  assert.ok(!overlaps({ ...box(0, 0), ...outside }, view));
});

test('le canevas limité retient l’ajout ; plein, il le décale', () => {
  const limit = box(0, 0, 500, 100);
  assert.deepEqual(freePlace(box(200, 0), [box(150, 0, 300, 100)], { limit }), { x: 26, y: 0 });
  assert.deepEqual(freePlace(box(200, 0), [box(200, 0), box(0, 0, 500, 100)], { limit }), { x: 224, y: 24 });
});

test('la grille aimantée garde ses pas', () => {
  const found = freePlace(box(40, 40), [box(0, 0, 190, 190)], { spacing: 20, gap: 20 });
  assert.equal(found.x % 20 || 0, 0);
  assert.equal(found.y % 20 || 0, 0);
  assert.ok(!overlaps({ ...box(0, 0), ...found }, box(0, 0, 190, 190)));
});

test('la place trouvée est la plus proche, et un tableau très rempli répond vite', () => {
  let seed = 7;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  for (let round = 0; round < 60; round++) {
    const taken = Array.from({ length: 12 }, () => box(Math.round(random() * 800 - 400), Math.round(random() * 800 - 400)));
    const wanted = box(0, 0);
    const found = freePlace(wanted, taken, { gap: 0 });
    assert.ok(!taken.some(other => overlaps({ ...wanted, ...found }, other)));
    const distance = Math.hypot(found.x, found.y);
    for (let x = -300; x <= 300; x += 10) for (let y = -300; y <= 300; y += 10) {
      if (Math.hypot(x, y) < distance - 1e-6) assert.ok(taken.some(other => overlaps(box(x, y), other)), `${round} : ${x},${y}`);
    }
  }
  const crowd = Array.from({ length: 10_000 }, (_, index) => box(index % 100 * 110 - 5500, Math.floor(index / 100) * 110 - 5500));
  const started = performance.now();
  const found = freePlace(box(0, 0), crowd, { view: box(-5500, -5500, 11_000, 11_000) });
  assert.ok(!crowd.some(other => overlaps({ ...box(0, 0), ...found }, other)));
  assert.ok(performance.now() - started < 1500);
});
