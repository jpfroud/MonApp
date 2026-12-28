import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearbyStickyPaper } from '../../src/sticky-proximity.ts';

const note = { id: 'repère', type: 'sticky', x: 0, y: 0, w: 200, h: 100, color: '#bde9e1' };
const paper = (x, y, notes, context = {}) => nearbyStickyPaper({ x, y }, notes, {
  isVisible: () => true, ...context,
});

test('proximity includes a note and a half around the paper, measures diagonals and follows rotation', () => {
  assert.deepEqual(paper(440, 8, [note]), { color: note.color, w: 267, h: 160 });
  assert.equal(paper(440.01, 8, [note]), undefined);
  assert.equal(paper(400, 260, [note]), undefined);
  assert.equal(paper(-48, -64, [note]).color, note.color);
  const turned = { ...note, rotation: 90, rotationActive: true };
  assert.equal(paper(391, 50, [turned]), undefined);
  assert.equal(paper(100, 380, [turned]).color, note.color);
});

test('nearest painted paper wins, with frontmost first on a tie', () => {
  const other = { ...note, id: 'devant', x: 300, color: '#ffffff', fill: '#f5c8d3', w: 90, h: 90 };
  assert.equal(paper(249, 30, [note, other]).color, note.color);
  assert.deepEqual(paper(250, 30, [note, other]), { color: other.fill, w: 160, h: 160 });
  assert.equal(paper(250, 30, [other, note]).color, note.color);
  assert.equal(paper(280, 30, [other, note]).color, other.fill);
});

test('only visible sticky notes from the target area can supply paper', () => {
  const inGrid = { ...note, id: 'rangée', frameParentId: 'grille' };
  const skipped = [inGrid, { ...note, type: 'rect' }, { ...note, opacity: 0 }, { ...note, id: 'hors-vue' }, { ...note, id: 'copie' }];
  const context = { isVisible: object => object.id !== 'hors-vue', linkedCopyIds: new Set(['copie']) };
  assert.equal(paper(225, 50, skipped, context), undefined);
  assert.equal(paper(225, 50, skipped, { ...context, grid: { id: 'autre' } }), undefined);
  const grid = { id: 'grille' };
  assert.equal(paper(225, 50, [note], { ...context, grid }), undefined);
  assert.equal(paper(225, 50, skipped, { ...context, grid }).color, note.color);
});

test('un post-it d’une zone libre donne son papier, celui d’une grille le garde', () => {
  const isFreeArea = id => id === 'zone';
  const inArea = { ...note, frameParentId: 'zone' };
  assert.equal(paper(225, 50, [inArea], { isFreeArea }).color, note.color);
  assert.equal(paper(225, 50, [{ ...note, frameParentId: 'grille' }], { isFreeArea }), undefined);
  assert.equal(paper(225, 50, [inArea], { isFreeArea, grid: { id: 'grille' } }), undefined);
});

test('confirmed dimensions prevail and a round outline needs compatible geometry and support', () => {
  const round = { ...note, shape: 'ellipse', h: 200, text: 'Source', linkUrl: 'https://example.test', tags: ['idée'] };
  const size = { w: 215, h: 128 };
  assert.deepEqual(paper(225, 50, [round], { size }), { color: note.color, ...size, shape: 'ellipse' });
  assert.deepEqual(paper(225, 50, [round], { size: { w: 95, h: 95 } }), { color: note.color, w: 95, h: 95, shape: 'ellipse' });
  const grid = { id: 'grille', roundNotes: true, noteAppearance: false };
  const notes = [{ ...round, frameParentId: grid.id }];
  assert.deepEqual(paper(225, 50, notes, { grid, size }), { color: note.color, ...size });
  assert.deepEqual(paper(225, 50, notes, { grid }), { color: note.color, w: 160, h: 160, shape: 'ellipse' });
  assert.deepEqual(paper(225, 50, notes, { grid: { ...grid, noteAppearance: true }, size }), { color: note.color, ...size, shape: 'ellipse' });
  assert.deepEqual(paper(225, 50, notes, { grid: { ...grid, roundNotes: false } }), { color: note.color, w: 160, h: 160 });
  assert.deepEqual(paper(225, 50, [{ ...note, color: undefined }]), { color: '#fff1a5', w: 267, h: 160 });
});

test('d’une zone à l’autre, seule une note presque touchée donne sa couleur', () => {
  const columns = [{ id: 'bleu', type: 'frame', x: 0, y: 0, w: 220, h: 400 }, { id: 'rose', type: 'frame', x: 240, y: 0, w: 400, h: 400 }];
  const held = { ...note, frameParentId: 'bleu' };
  const free = { isFreeArea: () => true };
  assert.equal(paper(400, 50, [...columns, held], free), undefined);
  assert.equal(paper(260, 50, [...columns, held], free).color, note.color);
  assert.equal(paper(400, 50, [...columns, { ...held, frameParentId: 'rose' }], free).color, note.color);
});
