import assert from 'node:assert/strict';
import test from 'node:test';
import { blankCopy, droppedObject, linkedCopy, linkedGap } from '../../src/linked-object.ts';

const note = { id: 'a', type: 'sticky', x: -84, y: -84, w: 168, h: 168, text: 'Idée', color: '#b2efe1', tags: ['Urgent'], groupId: 'g', frameParentId: 'z', locked: true, layer: 4, linkUrl: 'https://example.test' };
const place = object => object && [object.x, object.y];

test('la suite d’un objet garde son aspect et rien de ce qu’on y a mis', () => {
  const { id, ...copy } = blankCopy(note);
  assert.notEqual(id, note.id);
  assert.deepEqual(copy, { type: 'sticky', x: -84, y: -84, w: 168, h: 168, color: '#b2efe1', text: '' });
  const image = blankCopy({ id: 'i', type: 'image', x: 0, y: 0, w: 20, h: 20, url: 'data:image/png;base64,AA==', imageAlt: 'Vue' });
  assert.deepEqual([image.url, image.imageAlt], ['data:image/png;base64,AA==', 'Vue']);
  assert.equal(blankCopy({ id: 't', type: 'table', x: 0, y: 0, w: 20, h: 20, text: 'monapp-table/1\n[["Nom","Statut"],["A","B"]]' }).text, 'monapp-table/1\n[["",""],["",""]]');
});

test('elle se pose du côté demandé, compte la rotation et sort de la grille', () => {
  assert.deepEqual(['n', 'e', 's', 'w'].map(side => place(linkedCopy(note, side))),
    [[-84, -84 - 168 - linkedGap], [-84 + 168 + linkedGap, -84], [-84, -84 + 168 + linkedGap], [-84 - 168 - linkedGap, -84]]);
  const turned = linkedCopy({ id: 'r', type: 'rect', x: 0, y: 0, w: 200, h: 100, rotation: 90, rotationActive: true }, 'e');
  assert.deepEqual(place(turned).map(Math.round), [0, 200 + linkedGap]);
  const grid = { id: 'z', type: 'frame', x: -100, y: -200, w: 600, h: 400, gridArea: { version: 1, noteIds: ['a'] } };
  assert.deepEqual(place(linkedCopy(note, 'e', { grid })), [500 + linkedGap, -84]);
});

test('près du bord du tableau elle se rapproche ; sans place, rien', () => {
  const bounds = { width: 800, height: 600 };
  assert.deepEqual(place(linkedCopy({ ...note, x: 0 }, 'e', { bounds })), [232, -84]);
  assert.equal(linkedCopy({ ...note, x: 100 }, 'e', { bounds }), undefined);
  assert.deepEqual(place(linkedCopy({ ...note, x: 100 }, 'w', { bounds })), [100 - 168 - linkedGap, -84]);
});

test('au bout d’une flèche lâchée, le bord qui fait face au départ se pose au point', () => {
  const fresh = { id: 'b', type: 'rect', x: 0, y: 0, w: 100, h: 60 };
  assert.deepEqual(place(droppedObject(note, 'e', fresh, { x: 300, y: 0 })), [300, -30]);
  assert.deepEqual(place(droppedObject(note, 'e', fresh, { x: -300, y: 0 })), [-400, -30]);
  assert.deepEqual(place(droppedObject(note, 's', fresh, { x: 0, y: 300 })), [-50, 300]);
  // Tourné d’un quart, 200 × 100 en montre 100 × 200 : c’est ce bord-là qui touche le point.
  const turned = { id: 'r', type: 'rect', x: 0, y: 0, w: 200, h: 100, rotation: 90, rotationActive: true };
  assert.deepEqual(place(droppedObject(note, 'e', turned, { x: 300, y: 0 })).map(Math.round), [250, -50]);
});
