import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeNativeGridAreas } from '../../server/board-native-grid-areas.mjs';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { copyClipboardScene, copyObjects, readClipboardScene, readSelection, writeClipboardScene, writeSelection } from '../../src/clipboard.ts';

const mime = 'application/x-canevif-selection';
const header = 'Canevif/1\n';

function transfer(initial = []) {
  const contents = new Map(initial);
  return { setData: (type, payload) => contents.set(type, payload), getData: type => contents.get(type) ?? '' };
}

function gridFixture(count = 2) {
  const frame = { id: 'grid', type: 'frame', text: 'Atelier', x: -178.1, y: 121.3, w: 420 };
  const notes = Array.from({ length: count }, (_, index) => ({
    id: 'note-' + index, type: 'sticky', text: 'Idée ' + index, frameParentId: frame.id, w: 164, h: 60,
  }));
  const layout = layoutGridArea(frame, notes);
  const ordered = notes.map((note, index) => ({ ...note, ...layout.placements[index] }));
  const gridAreas = [{ objectId: frame.id, noteIds: ordered.map(({ id }) => id) }];
  const grid = { ...frame, w: layout.w, h: layout.h };
  const selection = [{ ...grid, gridArea: { version: 1, noteIds: gridAreas[0].noteIds } }, ...[...ordered].reverse()];
  return { grid, gridAreas, ordered, selection, portable: [grid, ...[...ordered].reverse()] };
}

test('clipboard V3 preserves a complete grid and its style while remapping canonical placement', () => {
  const { grid, gridAreas, ordered, selection, portable } = gridFixture();
  const [first, second] = ordered;
  const stickySketch = [[[250, 400], [850, 400]]];
  first.stickySketch = stickySketch;
  const style = { version: 1, label: { basis: first.text, runs: [{ start: 0, end: 4, bold: true }] } };
  const textFormats = [{ objectId: first.id, format: style }];
  const data = transfer();
  const start = { objects: selection, textFormats };
  const initial = structuredClone(start);
  writeClipboardScene(data, start);
  const text = data.getData('text/plain');
  assert.equal(data.getData(mime), text);
  assert.deepEqual(JSON.parse(text.slice(header.length)), { version: 3, objects: portable, textFormats, gridAreas });
  const decoded = readClipboardScene(transfer(), text.replace(header, 'Canevif/1\r\n'));
  assert.deepEqual(readClipboardScene(data, ''), decoded);
  assert.deepEqual(decoded, { objects: portable, textFormats, gridAreas });
  assert.throws(() => readSelection(data, ''), /invalide/u);

  const point = { x: 0.1, y: 4308.371 };
  const pasted = copyClipboardScene(decoded, point);
  const copiedFrame = pasted.objects.find(({ type }) => type === 'frame');
  const copiedFirst = pasted.objects.find(({ text: label }) => label === first.text);
  const copiedSecond = pasted.objects.find(({ text: label }) => label === second.text);
  assert.ok(pasted.objects.every(object => !Object.hasOwn(object, 'gridArea') && !selection.some(source => source.id === object.id)));
  assert.ok(pasted.objects.indexOf(copiedFrame) < pasted.objects.indexOf(copiedFirst));
  assert.equal(copiedFirst.frameParentId, copiedFrame.id);
  assert.equal(copiedSecond.frameParentId, copiedFrame.id);
  assert.deepEqual(copiedFirst.stickySketch, stickySketch);
  assert.equal(copiedSecond.stickySketch, undefined);
  assert.deepEqual(pasted.gridAreas, [{ objectId: copiedFrame.id, noteIds: [copiedFirst.id, copiedSecond.id] }]);
  assert.deepEqual(pasted.textFormats, [{ objectId: copiedFirst.id, format: style }]);
  assert.deepEqual(normalizeNativeGridAreas(pasted.gridAreas, pasted.objects), pasted.gridAreas);
  const projected = layoutGridArea(copiedFrame, [copiedFirst, copiedSecond]);
  assert.deepEqual([copiedFirst, copiedSecond].map(({ id, x, y }) => ({ id, x, y })), projected.placements);
  assert.notEqual(copyObjects(portable, point).find(({ text: label }) => label === second.text).x, copiedSecond.x);
  assert.deepEqual(start, initial);

  const fromCanvas = copyClipboardScene(start);
  assert.deepEqual(normalizeNativeGridAreas(fromCanvas.gridAreas, fromCanvas.objects), fromCanvas.gridAreas);
  assert.equal(fromCanvas.objects.find(({ type }) => type === 'frame').x, grid.x + grid.w + 24);
});

test('unstyled and empty complete grids use V3, while legacy copy remains static', () => {
  const { grid, gridAreas, selection, portable } = gridFixture(0);
  const data = transfer();
  writeClipboardScene(data, { objects: selection, textFormats: [] });
  assert.deepEqual(readClipboardScene(data, ''), { objects: portable, textFormats: [], gridAreas });
  const explicit = transfer();
  writeClipboardScene(explicit, { objects: portable, textFormats: [], gridAreas });
  assert.equal(explicit.getData(mime), data.getData(mime));
  const legacy = transfer();
  writeSelection(legacy, selection);
  assert.deepEqual(readClipboardScene(legacy, ''), { objects: [grid], textFormats: [] });
  assert.ok(!Object.hasOwn(copyObjects(selection)[0], 'gridArea'));
});

test('a note copied on its own remains ordinary and detaches the unselected grid', () => {
  const { ordered } = gridFixture();
  const data = transfer();
  writeClipboardScene(data, { objects: [ordered[0]], textFormats: [] });
  const decoded = readClipboardScene(data, '');
  assert.equal(decoded.objects[0].frameParentId, null);
  assert.ok(!Object.hasOwn(decoded, 'gridAreas'));
  assert.ok(Array.isArray(JSON.parse(data.getData(mime).slice(header.length))));
});

test('partial, malformed and incompatible V3 copies are refused before changing the clipboard', () => {
  const { grid, gridAreas, ordered, selection, portable } = gridFixture();
  const [first, second] = ordered;
  const prior = 'Contenu précédent';
  const data = transfer([['text/plain', prior]]);
  for (const badScene of [
    { objects: [selection[0], first], textFormats: [] },
    { objects: [...selection, { ...first, id: 'extra-note' }], textFormats: [] },
    { objects: selection, textFormats: [], gridAreas },
  ]) {
    assert.throws(() => writeClipboardScene(data, badScene), /grille|zone/u);
    assert.throws(() => copyClipboardScene(badScene), /grille|zone/u);
    assert.equal(data.getData('text/plain'), prior);
    assert.equal(data.getData(mime), '');
  }

  const v3 = { version: 3, objects: portable, textFormats: [], gridAreas };
  for (const malformed of [
    { ...v3, gridAreas: [] },
    { ...v3, extra: true },
    { ...v3, gridAreas: [{ ...gridAreas[0], extra: true }] },
    { ...v3, gridAreas: [{ ...gridAreas[0], noteIds: [second.id, first.id] }] },
    { ...v3, gridAreas: [{ ...gridAreas[0], noteIds: [first.id, first.id] }] },
    { ...v3, objects: [...selection] },
    { ...v3, objects: [grid, first, { ...second, x: second.x + 1 }] },
    { ...v3, objects: [grid, first, { ...second, groupId: 'mixed' }] },
  ]) assert.throws(() => readClipboardScene(transfer(), header + JSON.stringify(malformed)), Error);
  assert.throws(() => copyClipboardScene(v3, { x: 100_000_000, y: 200 }), /coordonnée/iu);
});

test('a full 199-note zone fits, and a 201-object selection is refused intact', () => {
  const { selection, gridAreas } = gridFixture(199);
  const data = transfer();
  writeClipboardScene(data, { objects: selection, textFormats: [] });
  const original = data.getData(mime);
  const decoded = readClipboardScene(data, '');
  assert.equal(decoded.objects.length, 200);
  assert.deepEqual(decoded.gridAreas, gridAreas);
  const pasted = copyClipboardScene(decoded, { x: 500.1, y: -234.183 });
  assert.equal(pasted.gridAreas[0].noteIds.length, 199);
  const tooLarge = { objects: [...selection, { ...selection[1], id: 'note-additional', frameParentId: null }], textFormats: [] };
  assert.throws(() => writeClipboardScene(data, tooLarge), /200 objets/u);
  assert.throws(() => copyClipboardScene(tooLarge), /200 objets/u);
  assert.equal(data.getData(mime), original);
});
