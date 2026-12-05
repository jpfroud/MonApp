import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersionObjects, versionChangesPageSize } from '../../src/version-comparison.ts';

const object = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 0, w: 100, h: 60, ...fields });
const scene = (...objects) => new Map(objects.map(entry => [entry.id, entry]));
const describe = entry => entry.type;

test('identifies added, changed and removed objects using IDs and confirmed fields', () => {
  const saved = [object('removed', { text: 'Historique' }), object('same'), object('changed', { x: 20, text: 'Avant' })];
  const live = scene(object('changed', { text: '<img src=x onerror=alert(1)>', x: 21 }), object('same'), object('added'));
  assert.deepEqual(compareVersionObjects(saved, live, describe), {
    added: [{ id: 'added', after: 'sticky' }],
    modified: [{ id: 'changed', before: 'Avant', after: '<img src=x onerror=alert(1)>', expectedNoteText: '<img src=x onerror=alert(1)>' }],
    removed: [{ id: 'removed', before: 'Historique' }],
  });
});

test('ignores JSON key order at each level and preserves array order and meaningful falsy values', () => {
  const saved = object('pen', { type: 'pen', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], layer: 0, locked: false });
  const retained = { id: 'pen', type: 'pen', h: 60, w: 100, x: 0, y: 0, layer: 0, locked: false,
    points: [{ y: 2, x: 1 }, { y: 4, x: 3 }], text: undefined };
  assert.deepEqual(compareVersionObjects([saved], scene(retained), describe), { added: [], modified: [], removed: [] });
  assert.equal(compareVersionObjects([saved], scene({ ...retained, points: retained.points.toReversed() }), describe).modified.length, 1);
  assert.equal(compareVersionObjects([saved], scene({ ...retained, locked: undefined }), describe).modified.length, 1);
  assert.equal(compareVersionObjects([saved], scene({ ...retained, layer: 1 }), describe).modified.length, 1);
});

test('excludes sidecars detached from the historical preview and still sees intrinsic content', () => {
  const card = object('card', { type: 'card', text: 'Titre' });
  const video = object('video', { type: 'video', attachmentId: null });
  const linked = object('marker');
  const currentCard = { ...card, cardAssigneeId: 'live-user' };
  const currentVideo = { ...video, attachmentId: 'live-video' };
  assert.equal(compareVersionObjects([card, video, linked], scene(currentCard, currentVideo, linked), describe).modified.length, 0);
  assert.deepEqual(compareVersionObjects([card, video, linked], scene(currentCard, { ...currentVideo, text: 'Nouveau titre' }, linked), describe)
    .modified.map(entry => entry.id), ['video']);
  const image = object('image', { type: 'image', imageAlt: 'Description initiale' });
  assert.deepEqual(compareVersionObjects([image], scene({ ...image, imageAlt: 'Nouvelle description' }), describe).modified,
    [{ id: 'image', before: 'Description initiale', after: 'Nouvelle description' }]);
});

test('keeps bounded literal labels and all results for later pages', () => {
  const label = '🟢'.repeat(100);
  const added = Array.from({ length: versionChangesPageSize + 1 }, (_, index) => object(String(index), { text: label }));
  const result = compareVersionObjects([], scene(...added), describe);
  assert.equal(result.added.length, versionChangesPageSize + 1);
  assert.deepEqual(result.added.at(-1), { id: String(versionChangesPageSize), after: '🟢'.repeat(96) + '…' });
});

test('detects changes to grid data without putting serialized cells in a label', () => {
  const table = object('grid', { type: 'table', text: 'monapp-table/1\n[[\"Enregistré\"]]' });
  const revised = { ...table, text: 'monapp-table/1\n[[\"Courant\"]]' };
  assert.deepEqual(compareVersionObjects([table], scene(revised), describe).modified,
    [{ id: 'grid', before: 'table', after: 'table' }]);
});

test('compares shape styles only when both historical and live scenes attest them', () => {
  const shape = object('shape', { type: 'rect', text: 'Libellé' });
  const format = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 4, bold: true }] } };
  const formats = { saved: new Map(), current: new Map([[shape.id, format]]) };
  assert.deepEqual(compareVersionObjects([shape], scene(shape), describe, formats).modified, []);
  assert.deepEqual(compareVersionObjects([shape], scene({ ...shape, x: 45 }), describe, formats).modified,
    [{ id: shape.id, before: shape.text, after: shape.text }]);
  assert.deepEqual(compareVersionObjects([shape], scene(shape), describe, { ...formats, shapeLabels: true }).modified,
    [{ id: shape.id, before: shape.text, after: shape.text, noteFormatChanged: true }]);
  assert.deepEqual(compareVersionObjects([shape], scene(shape), describe, { ...formats, saved: formats.current, shapeLabels: true }).modified, []);
});
