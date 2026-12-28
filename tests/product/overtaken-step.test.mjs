// Rejouer une étape n’efface pas ce qu’une autre personne a fait depuis ; ce que le serveur vérifie lui-même lui est laissé.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedObject, changesContent, overtakenStep } from '../../src/overtaken-step.ts';

const frame = { id: 'z', type: 'frame', x: 0, y: 0, w: 100, h: 100 };
const step = (next, last, now, extra = {}) => overtakenStep(next, last, () => now, () => extra.foreign ?? true, () => extra.dressed ?? false);
const update = (patch, more) => [{ kind: 'update', objectId: 'z', patch, ...more }];
const layout = { x: 0, y: 0, parentId: null };

test('la taille reste comparée quand le serveur ne vérifie que la place', () => {
  const [next, last] = [update({ x: 0, y: 0, w: 100, h: 100 }, { expectedFrameLayout: layout }), update({ x: 0, y: 0, w: 200, h: 200 })];
  assert.equal(step(next, last, { ...frame, w: 200, h: 200 }), undefined);
  assert.equal(step(next, last, { ...frame, w: 300, h: 260 }), 'changed');
  assert.equal(step(next, last, { ...frame, w: 300, h: 260 }, { foreign: false }), undefined, 'seul, tout s’annule');
  // La place, le serveur la juge, avec son propre message ; un verrou aussi.
  assert.equal(step(next, last, { ...frame, x: 50, w: 200, h: 200, locked: true }), undefined);
});

test('une garde plus précise couvre tout le changement', () => {
  const guard = { expectedFrameLayout: { ...layout, textResize: { w: 200 } } };
  assert.equal(step(update({ w: 100 }, guard), update({ w: 200 }), { ...frame, w: 300 }), undefined);
});

test('le texte est jugé par le serveur, les autres champs ici', () => {
  const [next, last] = [update({ text: 'a', fill: '#111111' }, { expectedText: 'b' }), update({ text: 'b', fill: '#222222' })];
  assert.equal(step(next, last, { ...frame, text: 'c', fill: '#222222' }), undefined);
  assert.equal(step(next, last, { ...frame, text: 'b', fill: '#333333' }), 'changed');
});

test('création reprise : une mise en forme ajoutée par quelqu’un compte ; un verrou fait attendre un changement', () => {
  const [remove, create] = [[{ kind: 'delete', objectId: 'z' }], [{ kind: 'create', object: frame }]];
  assert.equal(step(remove, create, frame), undefined);
  assert.equal(step(remove, create, frame, { dressed: true }), 'changed');
  assert.equal(step(update({ fill: '#111111' }), update({ fill: '#222222' }), { ...frame, fill: '#222222', locked: true }), 'locked');
});

test('dans une grille, retirer un post-it que le rangement a déplacé reste possible ; pas s’il a changé', () => {
  const note = { id: 'z', type: 'sticky', x: 0, y: 0, w: 10, h: 10, text: 'a', frameParentId: 'g' };
  const judge = (now, arranged) => overtakenStep([{ kind: 'delete', objectId: 'z' }], [{ kind: 'create', object: note }], () => now, () => true, () => false, arranged);
  assert.equal(judge({ ...note, x: 40 }, () => true), undefined);
  assert.equal(judge({ ...note, x: 40, text: 'b' }, () => true), 'changed');
  assert.equal(judge({ ...note, x: 40 }, ({ frameParentId }) => Boolean(frameParentId)), undefined);
  assert.equal(judge({ ...note, x: 40, frameParentId: 'h' }, () => true), 'changed', 'rangé ailleurs par quelqu’un');
  assert.equal(judge({ ...note, x: 40, frameParentId: null }, ({ frameParentId }) => Boolean(frameParentId)), 'changed', 'sorti de la grille par quelqu’un');
});

test('la place donnée par une grille n’est pas un changement de contenu', () => {
  assert.equal(changesContent({ x: 1, y: 2, w: 3 }), false);
  assert.equal(changesContent({ x: 1, text: 'a' }), true);
  assert.equal(changedObject(frame, { ...frame, x: 9 }, true), false);
  assert.equal(changedObject(frame, { ...frame, x: 9 }), true);
});
