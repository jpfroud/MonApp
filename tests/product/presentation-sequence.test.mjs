import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderedPresentationFrames, projectPresentationFrames } from '../../src/presentation-sequence.ts';
import { DatabaseSync } from 'node:sqlite';
import { newPlanner } from '../../server/planner.mjs';
import { createPresentationSequences, presentationSequenceSchema } from '../../server/presentation-sequence.mjs';

const first = { id: 'first', type: 'frame', x: 340, y: 0, w: 300, h: 200, layer: 10 };
const second = { ...first, id: 'second', x: -140, layer: -10 };
const created = { ...first, id: 'created', x: 50 };
const rectangle = { ...first, id: 'rectangle', type: 'rect' };

test('presentation order defaults to insertion and projects only current frames from the manifest', () => {
  const objects = [first, rectangle, second, created];
  assert.deepEqual(orderedPresentationFrames(objects), [first, second, created]);

  const sequence = { version: 'current', frames: [
    { id: second.id, omitted: false }, { id: 'deleted', omitted: true }, { id: rectangle.id, omitted: false },
    { id: first.id, omitted: true }, { id: second.id, omitted: true },
  ] };
  assert.deepEqual(projectPresentationFrames(objects, sequence), [
    { frame: second, omitted: false }, { frame: first, omitted: true }, { frame: created, omitted: false },
  ]);
  assert.deepEqual(orderedPresentationFrames(objects, sequence), [second, created]);
  assert.deepEqual(objects, [first, rectangle, second, created]);
});

test('un planificateur se présente en une étape, à l’écran comme sur le serveur ; une colonne restée seule en est une', () => {
  let made = 0;
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, () => `p${made += 1}`);
  const outside = { ...first, x: 5000 };
  assert.deepEqual(orderedPresentationFrames([outside, zone, ...columns]).map(({ id }) => id), [outside.id, zone.id]);
  assert.deepEqual(orderedPresentationFrames([outside, ...columns]).map(({ id }) => id), [outside.id, ...columns.map(({ id }) => id)]);

  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE boards (id TEXT PRIMARY KEY); CREATE TABLE board_objects (id TEXT, board_id TEXT, created_revision INTEGER, deleted INTEGER, payload TEXT)');
  db.exec(presentationSequenceSchema);
  db.prepare('INSERT INTO boards VALUES (?)').run('b');
  const sequences = createPresentationSequences(db, { requireBoard() {}, requireWriteBoard() {}, canFacilitate: () => true, transaction: run => run() });
  const insert = db.prepare('INSERT INTO board_objects VALUES (?, ?, ?, 0, ?)');
  for (const [index, object] of [outside, zone, ...columns].entries()) insert.run(object.id, 'b', index + 1, JSON.stringify(object));
  assert.deepEqual(sequences.sharedDeck('b').map(({ id }) => id), [outside.id, zone.id]);
  assert.deepEqual(sequences.editableRootOrder('b').frames.map(({ id }) => id), [outside.id, zone.id]);
  assert.equal(sequences.read('b').frames.length, 5, 'l’ordre enregistré garde toutes les zones');
  db.close();
});
