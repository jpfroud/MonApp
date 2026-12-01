import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyObjects } from '../../src/clipboard.ts';
import { parseStickyBatch, stickyBatchLimits, stickyBatchPlacement } from '../../src/sticky-batch.ts';

test('bulk stickies preserve Unicode and internal whitespace while applying limits before placement', () => {
  assert.deepEqual(parseStickyBatch('  Idée  claire  \r\n\u00A0\rÉtape\n📌 Pause\u2028Échange'), {
    notes: ['Idée  claire', 'Étape', '📌 Pause', 'Échange'], issue: null,
  });
  assert.deepEqual(parseStickyBatch(`Première\n\n${'🟠'.repeat(stickyBatchLimits.noteLength / 2 + 1)}`), {
    notes: [], issue: { kind: 'note-too-long', line: 3 },
  });
  const max = Array.from({ length: stickyBatchLimits.notes }, (_, index) => `Note ${index}`).join('\n');
  assert.equal(parseStickyBatch(max).notes.length, stickyBatchLimits.notes);
  assert.deepEqual(parseStickyBatch(`${max}\nDe trop`), { notes: [], issue: { kind: 'too-many-notes' } });
  assert.deepEqual(parseStickyBatch(' '.repeat(stickyBatchLimits.inputLength + 1)), { notes: [], issue: { kind: 'input-too-long' } });
});

test('bulk placement stays inside the board edge and keeps order, unique IDs and ordinary note dimensions', () => {
  const notes = Array.from({ length: 100 }, (_, index) => `Idée ${index + 1}`);
  const { bounds, objects } = stickyBatchPlacement(notes, { x: 1e8, y: -1e8 }, '#bde9e1');
  assert.equal(bounds.x + bounds.w, 1e8);
  assert.equal(bounds.y, -1e8);
  assert.deepEqual(objects.map(note => note.text), notes);
  assert.equal(new Set(objects.map(note => note.id)).size, notes.length);
  assert.equal(new Set(objects.map(note => `${note.x},${note.y}`)).size, notes.length);
  assert.ok(objects.every(note => note.type === 'sticky' && note.color === '#bde9e1' && note.w === 188 && note.h === 160
    && note.x >= -1e8 && note.x + note.w <= 1e8 && note.y >= -1e8 && note.y + note.h <= 1e8 && !note.frameParentId));
});

test('bulk placement within a locked workshop fits a native frame or rejects the complete batch', () => {
  const frame = { id: 'cadre-recette', x: 90, y: -400, w: 340, h: 260 };
  const { objects } = stickyBatchPlacement(['Ouvrir', 'Réagir', 'Clore'], { x: -120, y: 10 }, '#f9e1a9', frame);
  assert.equal(objects.length, 3);
  assert.ok(objects.every(note => note.frameParentId === frame.id && note.x >= frame.x && note.y >= frame.y &&
    note.x + note.w <= frame.x + frame.w && note.y + note.h <= frame.y + frame.h));
  const recreated = copyObjects(objects, { x: 260, y: -270 }, { restoreExternalFrameParents: true });
  assert.ok(recreated.every((note, index) => note.id !== objects[index].id && note.frameParentId === frame.id));
  assert.ok(copyObjects(objects).every(note => note.frameParentId === null));
  assert.throws(() => stickyBatchPlacement(['Trop grand'], { x: 0, y: 0 }, '#f9e1a9', { ...frame, w: 40 }), /cadre est trop petit/u);
});
