import assert from 'node:assert/strict';
import test from 'node:test';
import { freePlace } from '../../src/free-place.ts';
import { placeInGrid } from '../../src/actions/create-many.ts';
import { createUnaimedLanding } from '../../src/use-unaimed-landing.ts';
import { places } from '../../src/canvas-bounds.ts';
import { unaimedPlace } from '../../src/unaimed-place.ts';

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
  assert.deepEqual(freePlace(box(200, 0), [box(200, 0), box(0, 0, 500, 100)], { limit }), { x: 224, y: 0 });
  // Demandée hors du canevas, la place y revient.
  assert.deepEqual(freePlace(box(450, -30), [limit], { limit }), { x: 400, y: 0 });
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

test('un import évite zones et tableaux, même plus grands que la vue ; un autre ajout remplit la zone', () => {
  const view = box(-300, -300, 600, 600);
  const area = { id: 'z', type: 'frame', text: '', ...box(-1000, -1000, 2000, 2000) };
  const table = { id: 't', type: 'table', text: '', locked: true, ...box(-400, -400, 800, 800) };
  const wanted = box(-50, -50);
  assert.deepEqual(unaimedPlace([area], wanted, { view }), { x: -50, y: -50 });
  for (const objects of [[area], [table], [area, table]]) {
    const place = { ...wanted, ...unaimedPlace(objects, wanted, { view, apart: true }) };
    for (const object of objects) assert.ok(!overlaps(place, object));
  }
  // Dans la zone d’atelier imposée, l’import reste dedans, à côté du tableau.
  const held = { ...wanted, ...unaimedPlace([area, table], wanted, { view, limit: box(-1000, -1000, 2000, 2000), apart: true }) };
  assert.ok(!overlaps(held, table) && held.x >= -1000 && held.y >= -1000 && held.x <= 900 && held.y <= 900);
});

test('sous la souris, un contenu ne cache jamais son original ni la copie d’avant', () => {
  const view = box(-400, -400, 800, 800);
  const wanted = box(-50, -50);
  const aimed = (objects, at = wanted, more = {}) => unaimedPlace(objects, at, { view, aimed: true, ...more });
  // Une copie de flèche, même toute droite, s’écarte de la première ; les autres traits ne gênent pas.
  for (const line of [box(-50, -50, 200, 120), box(-50, -50, 200, 0), box(-50, -50, 0, 200)]) for (const type of ['arrow', 'line']) {
    const first = { id: 'f', type, text: '', ...line };
    const [shown] = places([first]);
    const place = aimed([first], shown);
    assert.ok(Math.hypot(place.x - shown.x, place.y - shown.y) > 1, type);
    assert.deepEqual(aimed([{ ...first, w: line.w + 90 }], shown), { x: shown.x, y: shown.y });
  }
  // Un objet ou une zone bien plus grands reçoivent la copie, zone comprise ; de même taille, ils l’écartent.
  const area = { id: 'z', type: 'frame', text: '', ...box(-300, -300, 600, 600) };
  assert.deepEqual(aimed([area], wanted, { zones: true }), { x: -50, y: -50 });
  assert.deepEqual(aimed([{ ...area, type: 'rect' }]), { x: -50, y: -50 });
  assert.notDeepEqual(aimed([{ ...area, ...wanted }], wanted, { zones: true }), { x: -50, y: -50 });
  // Vue tout entière dans l’original.
  const huge = box(-900, -900, 1800, 1800);
  assert.ok(!overlaps({ ...huge, ...aimed([{ id: 'r', type: 'rect', text: '', ...huge }], huge) }, huge));
});

test('un contenu plus grand qu’une zone se pose à côté d’elle au lieu de la cacher', () => {
  const zone = { id: 'z', type: 'frame', text: 'Zone', ...box(-170, -130, 340, 260) };
  const wide = box(-360, -170, 720, 340);
  assert.ok(!overlaps({ ...wide, ...unaimedPlace([zone], wide, { view: box(-400, -400, 800, 800) }) }, zone));
  assert.deepEqual(unaimedPlace([zone], box(-50, -50), {}), { x: -50, y: -50 });
  // Même quand la vue se trouve tout entière dans la zone.
  assert.ok(!overlaps({ ...wide, ...unaimedPlace([zone], wide, { view: box(-100, -100, 200, 200) }) }, zone));
  // La zone d’atelier imposée contient forcément l’ajout, même trop grand pour elle.
  assert.deepEqual(unaimedPlace([zone], wide, { limit: zone }), unaimedPlace([], wide, { limit: zone, view: undefined }));
});

test('un lot ramené dans le canevas se pose quand même à la place trouvée', () => {
  const limit = box(0, 0, 2000, 900);
  const scene = [{ id: 'p', type: 'rect', text: '', ...box(1300, 100, 700, 700) }];
  const landing = createUnaimedLanding(() => ({ objects: () => scene, covers: () => [], view: () => limit, limit: () => limit, spacing: () => 0, show: () => {} }));
  const notes = Array.from({ length: 9 }, (_, index) => ({ id: `n${index}`, type: 'sticky', text: '', ...box(0, 0, 200, 200) }));
  const lay = point => landing.land(point, at => placeInGrid(notes, at, limit), ({ objects }) => objects).made.objects;
  for (const note of lay(landing.unaimed({ x: 1900, y: 450 }))) assert.ok(!overlaps(note, scene[0]) && note.x >= 0 && note.x + note.w <= 2000);
  // Un point visé garde sa place, même occupée.
  assert.ok(lay({ x: 1650, y: 450 }).some(note => overlaps(note, scene[0])));
});

test('une grille recouvre les post-it qu’elle range, pas les autres objets', () => {
  const wanted = box(0, 0, 400, 400);
  assert.deepEqual(unaimedPlace([{ id: 'n', type: 'sticky', text: '', ...box(50, 50) }], wanted, { zones: true, gathers: true }), { x: 0, y: 0 });
  assert.notDeepEqual(unaimedPlace([{ id: 'r', type: 'rect', text: '', ...box(50, 50) }], wanted, { zones: true, gathers: true }), { x: 0, y: 0 });
});
