import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSnowbanks, deepestSnow, snowDepth, snowProfile } from '../../src/snow/snowbanks.ts';

const note = (id, x, y, more) => Object.freeze({ id, type: 'sticky', text: id, x, y, w: 160, h: 160, color: '#fff1a5', ...more });
const view = { x: 0, y: 0, zoom: 1 };
// Objets et listes gelés : la neige qui écrirait dans le tableau échouerait ici.
const ground = (objects, more) => ({ ordered: Object.freeze([...objects]), objects: new Map(objects.map(object => [object.id, object])), held: Object.freeze([]), unsettled: false,
  bounds: ({ x, y, w, h }) => ({ x, y, width: w, height: h }), mirrored: id => id === 'copie',
  openBelow: ({ type, text, y }) => type === 'frame' ? y + 64 : type === 'rect' && !text ? y : undefined, ...more });
const bearing = snow => [...snow.banks()].map(({ object }) => object.id).sort();
function settled(objects, more, at = view) {
  const snow = createSnowbanks();
  snow.settle(ground(objects, more), at, 1440, 800);
  return snow;
}

test('la neige se pose sur les post-it droits, visibles et libres', () => {
  const objects = [note('libre', 100, 100), note('rond', 300, 100, { shape: 'ellipse' }), note('tourné', 500, 100, { rotation: 20, turned: true }),
    note('pâle', 700, 100, { opacity: .4 }), note('choisi', 900, 100), note('ailleurs', 5000, 100), note('copie', 100, 500), note('forme', 1100, 100, { type: 'rect' })];
  assert.deepEqual(bearing(settled(objects, { held: ['choisi'] })), ['libre']);
  assert.deepEqual(bearing(settled(objects, {}, { x: 0, y: 0, zoom: .3 })), [], 'trop petit à l’écran');
  const many = Array.from({ length: 300 }, (_, index) => note(`n${index}`, index % 20 * 70, Math.floor(index / 20) * 50 + 20, { w: 65, h: 30 }));
  assert.ok(bearing(settled(many)).length <= 100);
});

test('elle ne cache jamais un voisin ni un texte', () => {
  const low = note('bas', 100, 300);
  assert.deepEqual(bearing(settled([low, note('collé', 100, 135)])), ['collé'], 'un post-it juste au-dessus');
  assert.deepEqual(bearing(settled([low, note('dessus', 150, 280, { type: 'text' })])), [], 'un objet posé devant');
  const wide = { type: 'frame', w: 600, h: 600 };
  assert.deepEqual(bearing(settled([note('zone', 0, 0, wide), low])), ['bas'], 'une zone porte ses post-it');
  assert.deepEqual(bearing(settled([note('fond', 0, 0, { ...wide, type: 'rect', text: '' }), low])), ['bas']);
  assert.deepEqual(bearing(settled([note('zone', 0, 0, wide), note('sous le titre', 100, 55)])), [], 'le titre d’une zone');
  assert.deepEqual(bearing(settled([note('écrit', 0, 0, { ...wide, type: 'rect' }), low])), [], 'une forme qui porte un texte');
});

test('hors de l’écran ou trop petite, elle attend ; elle ne reparaît que si rien n’est venu contre elle', () => {
  const low = note('bas', 100, 300);
  const snow = settled([low]);
  snow.grow(20, false);
  const [bank] = snow.banks();
  snow.settle(ground([low]), { x: 0, y: 0, zoom: .3 }, 1440, 800);
  assert.deepEqual([bank.clear, bank.shown, bank.age], [false, 0, 20], 'dézoom');
  snow.settle(ground([low]), view, 1440, 800);
  snow.grow(.2, false);
  assert.ok(bank.clear && bank.shown > 0 && bank.shown < 1);
  snow.settle(ground([low]), { x: 0, y: -5000, zoom: 1 }, 1440, 800);
  assert.equal(bank.clear, false, 'loin de l’écran');
  snow.settle(ground([low, note('voisin', 100, 138)]), view, 1440, 800);
  assert.ok(!bearing(snow).includes('bas'));
  // Son bord haut et le voisin du dessus sont hors de l’écran : la gêne se voit quand même.
  assert.deepEqual(bearing(settled([note('voisin', 100, 138), low], {}, { x: 0, y: -310, zoom: 1 })), ['voisin']);
});

test('elle grandit doucement, sans dépasser sa hauteur, avec un relief propre à chacun', () => {
  const snow = settled([note('un', 100, 100)]);
  const [bank] = snow.banks();
  assert.equal(snowDepth(bank), 0);
  snow.grow(20, false);
  assert.ok(snowDepth(bank) > 4 && snowDepth(bank) < 7, String(snowDepth(bank)));
  snow.grow(3600, false);
  assert.ok(snowDepth(bank) <= deepestSnow && snowDepth({ ...bank, object: { ...bank.object, h: 40 } }) <= 2);
  assert.deepEqual(snowProfile('un', 160), snowProfile('un', 160));
  assert.notDeepEqual(snowProfile('un', 160), snowProfile('deux', 160));
  for (let index = 0; index < 200; index++) {
    const profile = snowProfile(`post-it ${index}`, 40 + index * 5);
    assert.ok(profile.at(0) === 0 && profile.at(-1) === 0 && profile.every(value => value >= 0 && value <= 1));
  }
});

test('elle tombe quand le post-it est choisi, déplacé, modifié ou retiré, et seulement la sienne', () => {
  const one = note('un', 100, 100), two = note('deux', 400, 100);
  for (const [reason, next] of [
    ['choisi', ground([one, two], { held: ['un'] })], ['déplacé', ground([note('un', 101, 100), two])], ['agrandi', ground([note('un', 100, 100, { w: 200 }), two])],
    ['réécrit', ground([note('un', 100, 100, { text: 'autre' }), two])], ['recoloré', ground([note('un', 100, 100, { color: '#ffffff' }), two])], ['retiré', ground([two])],
    ['tenu', ground([one, two], { moving: { ids: ['un'], x: 0, y: 200 } })],
    ['couvert par un objet tenu', ground([one, two, note('trois', 900, 600)], { moving: { ids: ['trois'], x: -800, y: -600 } })],
  ]) {
    const pressed = settled([one, two]);
    pressed.check(ground([one, two, note('fond', 0, 0, { w: 900, h: 900 })], { moving: { ids: ['fond'], x: 0, y: 0 } }));
    assert.equal(bearing(pressed).length, 2, 'un simple appui sur le fond');
    const snow = settled([one, two]);
    snow.grow(20, false);
    snow.check(ground([{ ...one }, two]));
    assert.deepEqual(bearing(snow), ['deux', 'un'], 'une copie identique ne change rien');
    snow.check(next);
    assert.deepEqual(bearing(snow), ['deux'], reason);
    assert.equal(snow.falling().length, 1, reason);
    for (let frame = 0; frame < 40; frame++) snow.grow(1 / 60, false);
    assert.equal(snow.falling().length, 0);
  }
});

test('elle s’efface pendant un geste qu’elle ne sait pas suivre, puis revient', () => {
  const snow = settled([note('un', 100, 100)]);
  snow.grow(20, false);
  for (let frame = 0; frame < 9; frame++) snow.grow(1 / 60, true);
  assert.equal(snow.settled(), 0);
  for (let frame = 0; frame < 40; frame++) snow.grow(1 / 60, false);
  assert.equal(snow.settled(), 1);
  assert.deepEqual(bearing(snow), ['un']);
});
