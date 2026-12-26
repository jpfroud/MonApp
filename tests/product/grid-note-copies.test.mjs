import assert from 'node:assert/strict';
import { test } from 'node:test';
import { duplicateIntoGrids, pasteIntoGrid } from '../../src/grid-note-copies.ts';
import { recreatedGridPlaces } from '../../src/grid-note-history.ts';
import { gridBoard, ids, sticky } from './grid-board-support.mjs';

const grid = (id, noteIds, fields = {}) => ({ id, type: 'frame', text: id, x: 0, y: 0, w: 400, h: 400, gridArea: { version: 1, noteIds }, ...fields });
const note = (id, fields = {}) => ({ id, type: 'sticky', text: id, x: 20, y: 20, w: 100, h: 100, ...fields });
const held = (id, frameParentId, fields) => note(id, { frameParentId, ...fields });
/** Une grille « g » de trois post-it sur deux colonnes, puis un post-it libre. */
const scene = [grid('g', ['a', 'b', 'c']), held('a', 'g'), held('b', 'g', { x: 144 }), held('c', 'g', { y: 144 }), note('libre', { x: 900 })];
const copyOf = (...sources) => ({ copies: sources.map(id => note(`${id}'`)), sources: new Map(sources.map(id => [`${id}'`, id])) });
const duplicate = (objects, ...sources) => { const { copies, sources: originals } = copyOf(...sources); return duplicateIntoGrids(copies, originals, objects); };
const summary = result => result && result.objects.map(object => [object.id, object.frameParentId ?? null, result.places.get(object.id) ?? null]);

test('la copie d’un post-it de grille suit l’original', () => {
  assert.deepEqual(summary(duplicate(scene, 'b')), [['b\'', 'g', { after: 'b', index: 2 }]]);
  assert.equal(duplicate(scene, 'libre'), undefined);
});

test('plusieurs copies forment un bloc après le dernier original, dans l’ordre de la grille', () => {
  assert.deepEqual(summary(duplicate(scene, 'b', 'libre', 'a')),
    [['a\'', 'g', { after: 'b', index: 2 }], ['libre\'', null, null], ['b\'', 'g', { after: 'a\'', index: 3 }]]);
  const two = [...scene, grid('h', ['d'], { x: 500 }), held('d', 'h')];
  assert.deepEqual(summary(duplicate(two, 'c', 'd')), [['c\'', 'g', { after: 'c', index: 3 }], ['d\'', 'h', { after: 'd', index: 1 }]]);
});

test('une copie que le serveur n’a pas encore rangée se double aussi', () => {
  const pending = [...scene, held('a2', 'g')];
  assert.deepEqual(summary(duplicate(pending, 'a2')), [['a2\'', 'g', { after: 'a2', index: 4 }]]);
});

test('une grille verrouillée ne reçoit rien, une grille pleine le dit', () => {
  assert.equal(duplicate([{ ...scene[0], locked: true }, ...scene.slice(1)], 'a'), undefined);
  const names = Array.from({ length: 199 }, (_, index) => `p${index}`);
  const full = [grid('g', names), ...names.map(id => held(id, 'g'))];
  assert.throws(() => duplicate(full, 'p0'), /pleine/);
  assert.throws(() => pasteIntoGrid([note('x')], full, ['g'], { x: 0, y: 0 }), /pleine/);
  assert.deepEqual(summary(duplicate(full.slice(0, -1), 'p0')), [['p0\'', 'g', { after: 'p0', index: 1 }]]);
});

test('coller suit la sélection, sinon la grille qui couvre le milieu de la vue', () => {
  const away = { x: 5000, y: 5000 };
  const paste = (selected, center = away, at, objects = scene) => summary(pasteIntoGrid([note('x'), note('y')], objects, selected, center, at));
  const block = (after, index) => [['x', 'g', { after, index }], ['y', 'g', { after: 'x', index: index + 1 }]];
  assert.deepEqual(paste(['a']), block('a', 1));
  assert.deepEqual(paste(['b', 'a']), block('b', 2));
  assert.deepEqual(paste(['g']), block('c', 3), 'grille choisie : à la fin');
  assert.deepEqual(paste([], { x: 200, y: 200 }), block('c', 3), 'milieu de la vue dans la grille');
  assert.equal(paste([]), undefined);
  assert.equal(paste(['libre']), undefined);
  assert.equal(paste(['g', 'a']), undefined, 'une sélection mêlée ne désigne pas de grille');
  assert.equal(paste(['a'], away, undefined, [{ ...scene[0], locked: true }, ...scene.slice(1)]), undefined);
  // « Coller ici » : la place du pointeur, quelle que soit la sélection.
  assert.deepEqual(paste(['c'], away, { x: 130, y: 60 }), block('a', 1));
  assert.deepEqual(paste([], away, { x: 5, y: 60 }), block(null, 0));
  assert.deepEqual(paste([], { x: 0, y: 0 }, undefined, [grid('g', [])]), block(null, 0), 'grille vide');
});

test('ce qu’une grille ne range pas se colle comme avant', () => {
  for (const extra of [{ id: 't', type: 'text', x: 0, y: 0, w: 10, h: 10 }, note('g1', { groupId: 'groupe' }), note('m', { mindMapParentId: null })]) {
    assert.equal(pasteIntoGrid([note('x'), extra], scene, ['a'], { x: 200, y: 200 }), undefined);
  }
  assert.equal(pasteIntoGrid([], scene, ['a'], { x: 200, y: 200 }), undefined);
});

test('refaites sous d’autres identifiants, les copies gardent leur place les unes après les autres', () => {
  const created = [{ kind: 'create', object: held('x', 'g'), gridPlace: { after: 'a', index: 1 } }, { kind: 'create', object: held('y', 'g'), gridPlace: { after: 'x', index: 2 } },
    { kind: 'create', object: note('z') }, { kind: 'create', object: held('t', 'g'), gridPlace: { after: null, index: 0 } }];
  assert.deepEqual([...recreatedGridPlaces(created, new Map([['x', 'x2'], ['y', 'y2'], ['z', 'z2']]))],
    [['x2', { after: 'a', index: 1 }], ['y2', { after: 'x2', index: 2 }], ['t', { after: null, index: 0 }]]);
});

test('le serveur range les copies après l’original, même si quelqu’un l’a déplacé ou retiré', { timeout: 15_000 }, async t => {
  const { open, owner, editor, read, expectOrder } = await gridBoard(t, ids(5).map(id => sticky(id)));
  const [author, colleague] = [await open(owner), await open(editor)];
  const { objects } = await read();
  const copies = ['n2', 'n4'].map(id => sticky(`${id}-copie`));
  const { objects: created, places } = duplicateIntoGrids(copies, new Map([['n2-copie', 'n2'], ['n4-copie', 'n4']]), objects);
  // Un collègue ajoute un post-it en tête, puis retire l’original : le bloc garde son rang.
  assert.equal((await colleague.operate({ kind: 'create', object: sticky('neuf', { frameParentId: 'grille' }), gridPlace: { after: null, index: 0 } })).code, undefined);
  const reply = await author.batch(created.map(object => ({ kind: 'create', object, gridPlace: places.get(object.id) })));
  assert.equal(reply.code, undefined, reply.message);
  await expectOrder(['neuf', 'n1', 'n2', 'n3', 'n4', 'n2-copie', 'n4-copie', 'n5']);
  assert.equal((await colleague.operate({ kind: 'delete', objectId: 'n1' })).code, undefined);
  const again = duplicateIntoGrids([sticky('n1-copie')], new Map([['n1-copie', 'n1']]), objects);
  assert.equal((await author.operate({ kind: 'create', object: again.objects[0], gridPlace: again.places.get('n1-copie') })).code, undefined);
  await expectOrder(['neuf', 'n1-copie', 'n2', 'n3', 'n4', 'n2-copie', 'n4-copie', 'n5']);
});
