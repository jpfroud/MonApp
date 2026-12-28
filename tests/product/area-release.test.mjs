import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carryAttachments, releasesAreas } from '../../src/area-release.ts';

const area = { id: 'zone', type: 'frame', x: 0, y: 0, w: 400, h: 300 };
const grid = { ...area, id: 'grille', gridArea: { version: 1, noteIds: ['a', 'b', 'c'] } };
const note = (id, fields = {}) => ({ id, type: 'sticky', x: 20, y: 20, w: 90, h: 70, ...fields });
const attach = ({ id, x, y }, from, to) => ({ kind: 'update', objectId: id, patch: { frameParentId: to }, expectedFrameLayout: { x, y, parentId: from } });
const reader = objects => id => objects.find(object => object.id === id);
const names = changes => changes.map(change => change.objectId ?? change.object.id);

test('only a removal that keeps the content counts as « zone seule »', () => {
  const leave = attach(note('a'), 'zone', null);
  assert.equal(releasesAreas([leave, { kind: 'delete', objectId: 'zone' }]), true);
  assert.equal(releasesAreas([leave]), false, 'un objet sorti de sa zone n’en retire aucune');
  assert.equal(releasesAreas([{ kind: 'delete', objectId: 'zone' }, { kind: 'create', object: note('b') }]), false);
  assert.equal(releasesAreas(['a', 'zone'].map(objectId => ({ kind: 'delete', objectId }))), false, 'le contenu part avec elle');
  assert.equal(releasesAreas([{ ...leave, patch: { frameParentId: null, x: 3 } }, { kind: 'delete', objectId: 'zone' }]), false);
});

test('a returning area takes back what stayed there, wherever it sits inside now', () => {
  const [still, moved, gone, out, filed, locked] = [note('a'), note('b'), note('c'), note('d'), note('e'), note('f')];
  const changes = [{ kind: 'create', object: area }, ...[still, moved, gone, out, filed, locked].map(object => attach(object, null, 'zone'))];
  const carried = carryAttachments(changes, reader([still, { ...moved, x: 200, y: 150 }, { ...out, x: 900 },
    { ...filed, frameParentId: 'ailleurs' }, { ...locked, locked: true }]));
  assert.deepEqual(names(carried), ['zone', 'a', 'b']);
  // Verrouillé, il revient sur demande s’il tient en entier dans la zone ; l’application réessaie sans lui si le serveur le retient.
  const held = at => names(carryAttachments([changes[0], changes[6]], reader([{ ...locked, ...at, locked: true }]), true));
  assert.deepEqual(held({}), ['zone', 'f']);
  assert.deepEqual(held({ x: 5000 }), ['zone']);
  assert.equal(carried[1], changes[1], 'un objet qui n’a pas bougé garde sa comparaison');
  assert.deepEqual(carried[2].expectedFrameLayout, { x: 200, y: 150, parentId: null });
});

test('an object that overflowed its area before it left still returns to it', () => {
  const wide = note('a', { x: -40, w: 600 });
  const changes = [{ kind: 'create', object: area }, attach(wide, null, 'zone')];
  assert.deepEqual(names(carryAttachments(changes, reader([wide]))), ['zone', 'a']);
  assert.deepEqual(names(carryAttachments(changes, reader([{ ...wide, x: -41 }]))), ['zone']);
});

test('a returning grid only takes notes it can still arrange', () => {
  const notes = ['a', 'b', 'c', 'd'].map(id => note(id));
  const changes = [{ kind: 'create', object: grid }, ...notes.map(object => attach(object, null, 'grille'))];
  const [a, b, c, d] = notes;
  assert.deepEqual(names(carryAttachments(changes, reader([a, { ...b, groupId: 'groupe' }, { ...c, rotation: 12 }, { ...d, mindMapParentId: 'a' }]))),
    ['grille', 'a']);
});

test('a group never ends up half inside', () => {
  const [left, right] = [note('a', { groupId: 'duo' }), note('b', { groupId: 'duo', x: 150 })];
  const changes = [{ kind: 'create', object: area }, attach(left, null, 'zone'), attach(right, null, 'zone')];
  assert.deepEqual(names(carryAttachments(changes, reader([left, right]))), ['zone', 'a', 'b']);
  assert.deepEqual(names(carryAttachments(changes, reader([{ ...left, x: 250 }, { ...right, x: 380 }]))), ['zone']);
});

test('done again, the removal frees what is still in the area, at its present place', () => {
  const [moved, gone, filed] = [note('a', { frameParentId: 'zone' }), note('b'), note('c', { frameParentId: 'ailleurs' })];
  const changes = [attach(moved, 'zone', null), attach(gone, 'zone', null), attach(filed, 'zone', null), { kind: 'delete', objectId: 'zone' }];
  const carried = carryAttachments(changes, reader([{ ...moved, x: 900, y: 40 }, filed, area]));
  assert.deepEqual(names(carried), ['a', 'zone']);
  assert.deepEqual(carried[0].expectedFrameLayout, { x: 900, y: 40, parentId: 'zone' });
});
