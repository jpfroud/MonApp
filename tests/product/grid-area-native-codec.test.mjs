import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachNativeGridAreas, nativeGridAreasFromObjects, normalizeNativeGridAreas } from '../../server/board-native-grid-areas.mjs';

const grid = { id: 'grid', type: 'frame', x: 0, y: 0, w: 140, h: 80, text: '', locked: true };
const note = { id: 'note', type: 'sticky', x: 20, y: 20, w: 100, h: 40, text: '', frameParentId: grid.id, locked: true };
const entry = { objectId: grid.id, noteIds: [note.id] };

test('native grid metadata accepts existing locks and changes only the declared frames', () => {
  const free = { ...grid, id: 'free', x: 400 };
  const objects = [grid, note, free];
  const before = structuredClone(objects);
  const entries = normalizeNativeGridAreas([entry], objects);
  const attached = attachNativeGridAreas(objects, entries);
  assert.deepEqual(nativeGridAreasFromObjects(attached), entries);
  assert.deepEqual(attached[0], { ...grid, gridArea: { version: 1, noteIds: [note.id] } });
  assert.deepEqual(attached.slice(1), [note, free]);
  assert.deepEqual(objects, before);
  assert.throws(() => nativeGridAreasFromObjects([{ ...attached[0], gridArea: { version: 2, noteIds: [note.id] } }, note]),
    { code: 'invalid_request' });
});

test('native metadata rejects a nested grid, non-note child, and unsupported archive fields', () => {
  const parent = { ...grid, id: 'parent' };
  const rect = { ...note, type: 'rect' };
  assert.throws(() => normalizeNativeGridAreas([entry], [{ ...grid, frameParentId: parent.id }, note, parent]), { code: 'invalid_request' });
  assert.throws(() => normalizeNativeGridAreas([entry], [grid, rect]), { code: 'invalid_request' });
  assert.throws(() => normalizeNativeGridAreas([{ ...entry, version: 1 }], [grid, note]), { code: 'invalid_request' });
});

test('native metadata handles 199 canonical placements and rejects an otherwise valid 200th note', () => {
  function input(count) {
    const notes = Array.from({ length: count }, (_, index) => ({ ...note, id: `note-${index}`, y: 20 + 64 * index }));
    const frame = { ...grid, h: 40 + 40 * count + 24 * (count - 1) };
    return [[{ objectId: frame.id, noteIds: notes.map(({ id }) => id) }], [frame, ...notes]];
  }
  const [accepted, objects] = input(199);
  assert.deepEqual(normalizeNativeGridAreas(accepted, objects), accepted);
  assert.throws(() => normalizeNativeGridAreas(...input(200)), { code: 'invalid_request' });
});
