import assert from 'node:assert/strict';
import test from 'node:test';
import { gestureChanges, movedObjects, placeObjects } from '../../src/held-gestures.ts';

const note = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: id, ...fields });
const byId = objects => new Map(objects.map(object => [object.id, object]));

test('un geste retenu ne garde que les champs qu’il change', () => {
  const [a, b, line] = [note('a'), note('b'), note('line', { type: 'line', toId: 'a' })];
  const { toId, ...freed } = line;
  const changes = gestureChanges(byId([a, b, line]), byId([{ ...a, x: 40 }, b, { ...freed, w: 60 }]));
  assert.deepEqual([...changes], [['a', { x: 40 }], ['line', { w: 60, toId: undefined }]]);
  assert.equal(toId, 'a');
});

test('un objet créé ou disparu pendant le geste n’est pas retenu', () => {
  assert.equal(gestureChanges(byId([note('a')]), byId([note('nouveau')])).size, 0);
  const same = byId([note('a')]);
  assert.equal(gestureChanges(same, same).size, 0);
});

test('un texte ou un trait en attente ne passe pas pour un déplacement', () => {
  const gesture = (...changes) => ({ changes: new Map(changes), ghosts: [] });
  assert.deepEqual([...movedObjects([gesture(['a', { x: 10 }], ['b', { text: 'Titre' }]), gesture(['c', { h: 40 }])])], ['a', 'c']);
  assert.equal(movedObjects([]).size, 0);
});

test('la place affichée suit l’ordre des gestes et laisse le reste évoluer', () => {
  const place = placeObjects([new Map([['a', { x: 10, y: 10 }]]), new Map([['a', { x: 30 }]])]);
  assert.deepEqual(place(note('a', { text: 'corrigé entre-temps' })), note('a', { x: 30, y: 10, text: 'corrigé entre-temps' }));
});

test('un même objet reçu rend la même copie, un objet sans geste reste lui-même', () => {
  const place = placeObjects([new Map([['a', { x: 10 }]])]);
  const [a, b] = [note('a'), note('b')];
  assert.equal(place(a), place(a));
  assert.notEqual(place(a), a);
  assert.equal(place(b), b);
  assert.notEqual(place({ ...a }), place(a));
  assert.equal(a.x, 0);
});
