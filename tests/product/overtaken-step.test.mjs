// Rejouer une étape n’efface pas ce qu’une autre personne a fait depuis ; ce que le serveur vérifie lui-même lui est laissé.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedObject, changesContent, keptFromRemoval, overtakenStep } from '../../src/overtaken-step.ts';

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

test('une liaison posée où on la voyait, parce que son objet est parti, n’a pas été changée par quelqu’un', () => {
  const line = { id: 'l', type: 'connector', x: 0, y: 0, w: 1, h: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], fromId: 'a', toId: 'b' };
  const settled = { ...line, x: 160, y: 40, w: 240, h: 90, points: [{ x: 0, y: 0 }, { x: 240, y: 90 }] };
  const judge = (now, ...left) => overtakenStep([{ kind: 'delete', objectId: 'l' }], [{ kind: 'create', object: line }], id => new Map([now, ...left].map(object => [object.id, object])).get(id), () => true);
  const [a, b] = [{ id: 'a', type: 'sticky' }, { id: 'b', type: 'sticky' }];
  assert.equal(judge(settled, a), undefined);
  assert.equal(judge(settled, a, b), 'changed', 'ses deux objets sont là : quelqu’un l’a déplacée');
  assert.equal(judge({ ...settled, stroke: '#ff0000' }, a), 'changed');
  assert.equal(judge({ ...settled, toId: null }, a), 'changed', 'détachée par quelqu’un');
  const moved = { x: 10, y: 10, w: 1, h: 1, points: line.points };
  const move = [{ kind: 'update', objectId: 'l', patch: moved }], back = [{ kind: 'update', objectId: 'l', patch: { x: 0, y: 0, w: 1, h: 1, points: line.points } }];
  assert.equal(overtakenStep(back, move, id => ({ l: settled, a })[id], () => true), undefined);
  assert.equal(overtakenStep(back, move, id => ({ l: settled, a, b })[id], () => true), 'changed');
});

test('de plusieurs copies à retirer, celles que quelqu’un a changées restent, avec ce qui les porte ou qu’elles relient', () => {
  const zone = { ...frame, id: 'zone' }, note = { ...frame, id: 'note', type: 'sticky', frameParentId: 'zone' }, other = { ...frame, id: 'autre', type: 'sticky' };
  const made = [zone, note, other], now = new Map(made.map(object => [object.id, object]));
  const kept = (changed, objects = made) => [...keptFromRemoval(objects.map(({ id }) => ({ kind: 'delete', objectId: id })), objects.map(object => ({ kind: 'create', object })),
    id => changed[id] ?? now.get(id), id => Boolean(changed[id]))].toSorted();
  assert.deepEqual(kept({ note: { ...note, text: 'Repris' } }), ['note', 'zone']);
  assert.deepEqual(kept({}), []);
  assert.deepEqual(kept({ autre: { ...other, text: 'Repris' } }, [other]), [], 'un seul objet : l’étape se juge comme avant');
});
