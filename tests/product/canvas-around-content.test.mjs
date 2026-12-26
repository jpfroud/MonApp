import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { isBoardCanvasBounds } from '../../server/board-canvas-bounds.mjs';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.')) return next(`${specifier}.ts`, context); throw error; }
} });
const { canvasAroundContent, objectsOutsideCanvas } = await import('../../src/canvas-bounds.ts');

const note = (id, x, y, more) => ({ id, type: 'sticky', x, y, w: 200, h: 140, ...more });
const size = { width: 1000, height: 800 };

test('le cadre se centre sur un contenu loin de l’origine', () => {
  const notes = [note('a', 2700, 900), note('b', 3000, 900), note('c', 2700, 1200)];
  const frame = canvasAroundContent(notes, size);
  assert.deepEqual(frame, { ...size, x: 2950, y: 1120 });
  assert.equal(objectsOutsideCanvas(notes, frame), 0);
  assert.equal(objectsOutsideCanvas(notes, size), 3);
});

test('sans contenu visible, ou autour de l’origine, le cadre n’a pas de centre', () => {
  assert.deepEqual(canvasAroundContent([], size), size);
  assert.deepEqual(canvasAroundContent([note('a', 5000, 0, { opacity: 0 })], size), size);
  assert.deepEqual(canvasAroundContent([note('a', -100, -70)], size), size);
});

test('un contenu trop étendu garde le plus d’objets, jamais le vide entre deux groupes', () => {
  const notes = [note('seul', -9000, 0), note('a', 4000, 0), note('b', 4300, 0), note('c', 4000, 300)];
  const frame = canvasAroundContent(notes, size);
  assert.deepEqual(frame, { ...size, x: 4250, y: 220 });
  assert.equal(objectsOutsideCanvas(notes, frame), 1);
  // Un objet plus grand que le cadre reste dedans par son milieu.
  assert.deepEqual(canvasAroundContent([note('grand', 3000, 0, { w: 4000, h: 200 })], size), { ...size, x: 5000, y: 100 });
});

test('une ligne attachée compte là où on la voit', () => {
  const line = { id: 'ligne', type: 'connector', x: -20_000, y: 0, w: 10, h: 10, fromId: 'a', toId: 'b' };
  const scene = [note('a', 2700, 900), note('b', 3200, 900), line];
  const frame = canvasAroundContent(scene, size);
  assert.equal(objectsOutsideCanvas(scene, frame), 0);
});

test('le centre reste accepté par le serveur, même pour un objet posé tout au bord', () => {
  const placed = canvasAroundContent([{ id: 'bord', type: 'sticky', text: '', x: 1e8, y: -1e8, w: 200, h: 200 }], { width: 640, height: 480 });
  assert.deepEqual(placed, { width: 640, height: 480, x: 1e8, y: -99_999_900 });
  assert.equal(isBoardCanvasBounds(placed), true);
});
