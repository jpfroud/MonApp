import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { newPlanner } from '../../server/planner.mjs';
import { normalizeNativeGridAreas } from '../../server/board-native-grid-areas.mjs';

const sources = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sources) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { librarySelection } = await import('../../src/content-library/library-scene.ts');
const { recoveredScene } = await import('../../src/versions/recovered-scene.ts');
const { copyClipboardScene } = await import('../../src/clipboard.ts');
const { buildBreakoutFrameCopies } = await import('../../src/breakout-frame-copies.ts');
const { projectDiagramFrame } = await import('../../src/diagram-frame.ts');
const { objectsLaidOver } = await import('../../src/export-coverage.ts');
const { buildEditablePowerPointScene } = await import('../../src/board-pptx-editable-scene.ts');
const { copyGesture, removalGesture } = await import('../../src/visitor/scene.ts');
const { visitorEditLimit } = await import('../../src/visitor/edits.ts');
hook.deregister();

/** Un planificateur dont la première colonne porte deux post-it, à côté d’un post-it étranger. */
function plannerBoard() {
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const notes = ['Maquette', 'Relecture'].map(text => ({ id: randomUUID(), type: 'sticky', text, x: 0, y: 0, w: 160, h: 160, frameParentId: columns[0].id }));
  const { w, h, placements } = layoutGridArea(columns[0], notes, []);
  const filled = { ...columns[0], w, h, gridArea: { version: 1, noteIds: notes.map(({ id }) => id) } };
  const placed = notes.map((note, index) => ({ ...note, x: placements[index].x, y: placements[index].y }));
  return { zone, columns: [filled, ...columns.slice(1)], notes: placed, objects: [zone, filled, ...columns.slice(1), ...placed,
    { id: randomUUID(), type: 'sticky', text: 'Ailleurs', x: 5000, y: 0, w: 160, h: 160 }] };
}
const texts = objects => objects.map(({ text }) => text).sort();
const wanted = ['En cours', 'Fait', 'Maquette', 'Planificateur', 'Relecture', 'À faire'];

test('un planificateur part entier : bibliothèque, vue du diagramme et compte de l’export', () => {
  const { zone, objects } = plannerBoard();
  assert.deepEqual(texts(librarySelection(objects, [zone.id], new Set())), wanted);
  assert.deepEqual(texts(projectDiagramFrame(objects, zone.id).objects), wanted);
  assert.deepEqual(objectsLaidOver(objects, [zone]), []);
});

test('une flèche entre deux colonnes part avec le planificateur, une flèche vers le dehors reste', () => {
  const { zone, columns, objects } = plannerBoard();
  const arrow = (text, toId) => ({ id: randomUUID(), type: 'connector', text, x: 0, y: 0, w: 10, h: 10, fromId: columns[0].id, toId, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] });
  const scene = [...objects, arrow('Suite', columns[2].id), arrow('Dehors', objects.at(-1).id)];
  assert.deepEqual(texts(librarySelection(scene, [zone.id], new Set())), [...wanted, 'Suite'].sort());
});

test('un planificateur repris d’une version se pose avec ses colonnes, encore en grille', () => {
  const { zone, objects } = plannerBoard();
  const { scene } = recoveredScene({ objects }, [zone.id]);
  const copy = copyClipboardScene(scene, { x: 9000, y: 40 }, { shapeLabels: true });
  assert.deepEqual(texts(copy.objects), wanted);
  assert.equal(normalizeNativeGridAreas(copy.gridAreas, copy.objects).length, 3);
  assert.deepEqual(copy.gridAreas.map(({ noteIds }) => noteIds.length).sort(), [0, 0, 2]);
});

test('une grille abîmée dans la version revient en zone libre, avec ses post-it', () => {
  const { columns: [column], objects } = plannerBoard();
  const { scene } = recoveredScene({ objects: objects.map(object => object.text === 'Relecture' ? { ...object, y: object.y + 40 } : object) }, [column.id]);
  assert.equal(scene.gridAreas, undefined);
  assert.deepEqual(texts(copyClipboardScene(scene, { x: 0, y: 0 }).objects), ['Maquette', 'Relecture', 'À faire']);
});

test('chaque groupe d’un atelier reçoit les colonnes et leurs post-it, en grille', () => {
  const { zone, objects } = plannerBoard();
  const { objects: copies, frameIds, gridAreas } = buildBreakoutFrameCopies(objects, zone.id, 2);
  assert.equal(copies.length, 12);
  assert.equal(normalizeNativeGridAreas(gridAreas, copies).length, 6);
  assert.deepEqual(frameIds.map(id => copies.find(object => object.id === id).text), ['Planificateur · Groupe 1', 'Planificateur · Groupe 2']);
});

test('la diapositive modifiable d’une zone montre la grille posée dedans', () => {
  const { columns: [column], notes } = plannerBoard();
  const { gridArea, points, ...grid } = column;
  const area = { id: randomUUID(), type: 'frame', text: 'Synthèse', x: -100, y: -100, w: 900, h: 900 };
  const slides = buildEditablePowerPointScene([area, grid, ...notes], undefined, new Set(), [], new Set(), new Set([grid.id]));
  const shown = slides.find(({ title }) => title === 'Synthèse').shapes.map(({ text }) => text);
  for (const text of ['À faire', 'Maquette', 'Relecture']) assert.ok(shown.includes(text), text);
});

test('un visiteur qui supprime un planificateur choisit pour ses colonnes ; le doubler est refusé', () => {
  const { zone, objects } = plannerBoard();
  assert.equal(removalGesture(objects, [zone.id]).ask?.count, 1);
  const locked = objects.map(object => object.gridArea ? { ...object, locked: true } : object);
  assert.ok('refusal' in removalGesture(locked, [zone.id], 'remove'));
  const { edits } = removalGesture(objects, [zone.id], 'remove');
  assert.equal(edits.filter(({ kind }) => kind === 'delete').length, 6);
  assert.ok(visitorEditLimit >= 6);
  assert.ok('refusal' in copyGesture(objects, librarySelection(objects, [zone.id], new Set()), new Map()));
});
