import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyClipboardScene, matchesClipboardScene, readClipboardScene, readSelection, writeClipboardScene, writeSelection } from '../../src/clipboard.ts';

const mime = 'application/x-canevif-selection';
const first = { id: 'z-auto', type: 'sticky', x: 30, y: 40, w: 150, h: 90, text: 'été\nsuite', frameParentId: 'frame' };
const second = { id: 'a-manuel', type: 'sticky', x: 250, y: 50, w: 100, h: 80, text: 'Second', fontSize: 24 };
const frame = { id: 'frame', type: 'frame', x: 0, y: 0, w: 420, h: 300 };
const firstFormat = { version: 1, label: { basis: first.text, runs: [
  { start: 0, end: 3, family: 'serif', underline: true, link: 'https://example.test/fiche' },
  { start: 4, end: 9, strikethrough: true },
], list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 4, kind: 'bullet', depth: 2 }] } };
const secondFormat = { version: 1, label: { basis: second.text, runs: [{ start: 0, end: 6, family: 'mono', italic: true }] } };
const textFormats = [{ objectId: second.id, format: secondFormat }, { objectId: first.id, format: firstFormat }];
const scene = { objects: [first, second, frame], textFormats };

function clipboard(initial = []) {
  const contents = new Map(initial);
  return { setData: (type, payload) => contents.set(type, payload), getData: type => contents.get(type) ?? '' };
}

function encode(payload) {
  return `Canevif/1\n${JSON.stringify(payload)}`;
}

test('a same-tab paste accepts the native CRLF header but rejects empty or conflicting clipboard variants', () => {
  const data = clipboard();
  const encoded = writeClipboardScene(data, scene);
  assert.equal(matchesClipboardScene(data, encoded), true);
  assert.equal(matchesClipboardScene(clipboard(), encoded), false);
  assert.equal(matchesClipboardScene(clipboard([['text/plain', encoded.replace('\n', '\r\n')]]), encoded), true);
  data.setData('text/plain', encoded.replace('été', 'autre'));
  assert.equal(matchesClipboardScene(data, encoded), false);
  data.setData('text/plain', encoded);
  data.setData(mime, encoded.replace('été', 'autre'));
  assert.equal(matchesClipboardScene(data, encoded), false);
});

test('a selection with a sketch uses V2 even without styled text and remaps only object identities', () => {
  const stickySketch = [[[50, 180], [620, 480]], [[1000, 1000]]];
  const objects = [{ ...second, stickySketch }];
  const data = clipboard();
  writeClipboardScene(data, { objects, textFormats: [] });
  const encoded = data.getData('text/plain');
  assert.equal(data.getData(mime), encoded);
  assert.deepEqual(JSON.parse(encoded.slice('Canevif/1\n'.length)), { version: 2, objects, textFormats: [] });
  assert.throws(() => readSelection(data, ''), /invalide/u);

  const decoded = readClipboardScene(clipboard(), encoded.replace('Canevif/1\n', 'Canevif/1\r\n'));
  assert.deepEqual(decoded, { objects, textFormats: [] });
  assert.deepEqual(readClipboardScene(clipboard(), encode(objects)), decoded);
  const pasted = copyClipboardScene(decoded, { x: 800, y: 120 });
  assert.deepEqual(pasted.objects[0].stickySketch, stickySketch);
  assert.notEqual(pasted.objects[0].id, second.id);
  assert.notEqual(pasted.objects[0].x, second.x);
  const mixed = { objects: [{ ...first, stickySketch }, second, frame], textFormats };
  writeClipboardScene(data, mixed);
  assert.deepEqual(readClipboardScene(data, '').objects[0].stickySketch, stickySketch);
  assert.deepEqual(readClipboardScene(data, '').textFormats, textFormats);

  assert.throws(() => readClipboardScene(clipboard(), encode({ version: 2, objects: [second], textFormats: [] })), /aucune/u);
  assert.throws(() => readClipboardScene(clipboard(), encode({ version: 2, textFormats: [],
    objects: [{ ...second, stickySketch: [[[1001, 200]]] }],
  })), /croquis/u);
});

test('a simple scene writes the exact V1 representation for legacy and current paste', () => {
  const legacy = clipboard();
  const current = clipboard();
  const plain = { objects: [second, first, frame], textFormats: [] };
  writeSelection(legacy, plain.objects);
  writeClipboardScene(current, plain);
  for (const type of [mime, 'text/plain']) assert.equal(current.getData(type), legacy.getData(type));
  assert.deepEqual(readClipboardScene(legacy, ''), plain);
  assert.deepEqual(readSelection(current, ''), plain.objects);
  assert.equal(readClipboardScene(clipboard(), 'Texte brut'), undefined);
});

test('V2 carries both distinct note formats through native and CRLF text clipboard paths', () => {
  const data = clipboard();
  const original = structuredClone(scene);
  writeClipboardScene(data, scene);
  const text = data.getData('text/plain');
  assert.equal(text, data.getData(mime));
  assert.ok(text.startsWith('Canevif/1\n'));
  assert.deepEqual(JSON.parse(text.slice('Canevif/1\n'.length)), { version: 2, ...scene });
  assert.deepEqual(readClipboardScene(data, ''), scene);
  const windowsText = text.replace('Canevif/1\n', 'Canevif/1\r\n');
  assert.deepEqual(readClipboardScene(clipboard(), windowsText), scene);
  assert.throws(() => readSelection(clipboard(), windowsText), /invalide/u);

  const copied = copyClipboardScene(structuredClone(scene), { x: 500, y: 400 });
  const [copiedFrame, copiedFirst, copiedSecond] = copied.objects;
  assert.deepEqual(copied.objects.map(object => object.type), ['frame', 'sticky', 'sticky']);
  assert.deepEqual([copiedFirst.text, copiedSecond.text], [first.text, second.text]);
  assert.ok(copied.objects.every(object => !scene.objects.some(source => source.id === object.id)));
  assert.ok(copiedSecond.id < copiedFirst.id);
  assert.equal(copiedFirst.frameParentId, copiedFrame.id);
  assert.equal(Object.hasOwn(copiedFirst, 'fontSize'), false);
  assert.equal(copiedSecond.fontSize, second.fontSize);
  assert.deepEqual(copied.textFormats, [
    { objectId: copiedSecond.id, format: secondFormat }, { objectId: copiedFirst.id, format: firstFormat },
  ]);
  assert.deepEqual(scene, original);
});

test('malformed, incomplete or oversized rich selections fail as a whole', () => {
  const v2 = { version: 2, ...scene };
  for (const payload of [
    { ...v2, version: 3 }, { ...v2, extra: true }, { ...v2, objects: [] }, { ...v2, textFormats: [] },
    { ...v2, textFormats: null }, { ...v2, textFormats: [textFormats[0], textFormats[0]] },
    { ...v2, textFormats: [{ ...textFormats[0], objectId: 'absent' }] },
    { ...v2, textFormats: [{ ...textFormats[0], objectId: frame.id }] },
    { ...v2, textFormats: [{ ...textFormats[0], format: firstFormat }] },
    { ...v2, objects: Array.from({ length: 201 }, (_, index) => ({ ...second, id: `note-${index}` })) },
  ]) assert.throws(() => readClipboardScene(clipboard(), encode(payload)), Error);
  assert.throws(() => readClipboardScene(clipboard(), 'Canevif/1\n' + ' '.repeat(8 * 1024 * 1024)), /volumineux/u);
  assert.throws(() => readClipboardScene(clipboard([[mime, 'Canevif/1\n{']]), encode([first, second, frame])), /illisible/u);

  const invalidFormat = structuredClone(firstFormat);
  invalidFormat.label.runs[0].link = 'https://person@example.test/fiche';
  const unsafe = { ...scene, textFormats: [textFormats[0], { objectId: first.id, format: invalidFormat }] };
  const previous = 'Contenu précédent';
  const data = clipboard([['text/plain', previous]]);
  assert.throws(() => writeClipboardScene(data, unsafe), { code: 'invalid_request' });
  assert.throws(() => copyClipboardScene(unsafe), { code: 'invalid_request' });
  assert.equal(data.getData('text/plain'), previous);
  assert.equal(data.getData(mime), '');
});

test('shape-rich V2 and mixed V3 selections preserve their whole sidecar only for a capable client', () => {
  const shape = { id: 'forme', type: 'rect', shape: 'rectangle', x: 8, y: 12, w: 70, h: 45, text: 'Projet' };
  const shapeFormat = { version: 1, label: { basis: shape.text, runs: [{ start: 0, end: 6, bold: true }] } };
  const plainGrid = { ...frame, w: 250, h: 80 };
  const modern = { shapeLabels: true };
  for (const [version, candidate] of [
    [2, { objects: [shape], textFormats: [{ objectId: shape.id, format: shapeFormat }] }],
    [3, { objects: [plainGrid, shape], textFormats: [{ objectId: shape.id, format: shapeFormat }],
      gridAreas: [{ objectId: plainGrid.id, noteIds: [] }] }],
  ]) {
    const data = clipboard([['text/plain', 'Contenu à conserver']]);
    assert.throws(() => writeClipboardScene(data, candidate), { code: 'invalid_request' });
    assert.equal(data.getData('text/plain'), 'Contenu à conserver');
    writeClipboardScene(data, candidate, modern);
    assert.deepEqual(JSON.parse(data.getData(mime).slice('Canevif/1\n'.length)), { version, ...candidate });
    assert.throws(() => readClipboardScene(data, ''), { code: 'invalid_request' });
    const parsed = readClipboardScene(data, '', modern);
    assert.deepEqual(parsed, candidate);
    assert.throws(() => copyClipboardScene(parsed), { code: 'invalid_request' });
    const copy = copyClipboardScene(parsed, { x: 200, y: 300 }, modern);
    const copiedShape = copy.objects.find(object => object.type === 'rect');
    assert.notEqual(copiedShape.id, shape.id);
    assert.deepEqual(copy.textFormats, [{ objectId: copiedShape.id, format: shapeFormat }]);
    if (version === 3) assert.deepEqual(copy.gridAreas, [{ objectId: copy.objects[0].id, noteIds: [] }]);
  }
});
