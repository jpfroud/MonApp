import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, detachExternalLinks, readSelection } from '../../src/clipboard.ts';
import { currentPrototypeInteractions, prototypeFrames, prototypeInteractions } from '../../src/prototype-layout.ts';

const first = { id: 'accueil', type: 'frame', x: 0, y: 0, w: 200, h: 100, text: 'Accueil' };
const nested = { id: 'detail', type: 'frame', x: 30, y: 10, w: 100, h: 50, frameParentId: first.id, text: 'Détail' };
const last = { ...first, id: 'destination', x: 400, text: 'Destination' };
const hotspot = { id: 'action', type: 'rect', x: 40, y: 20, w: 20, h: 10, prototypeTargetId: last.id, text: 'Continuer' };

test('a checkbox marker accepts only a labelled native rectangle without a prototype destination', () => {
  const checkbox = { id: 'checkbox', type: 'rect', x: 40, y: 20, w: 120, h: 30,
    text: 'Activer <les notifications>', prototypeControl: 'checkbox' };
  assert.deepEqual(boardObjectInput(checkbox), checkbox);
  assert.deepEqual(boardObjectInput({ ...checkbox, shape: 'rectangle', prototypeTargetId: null }),
    { ...checkbox, shape: 'rectangle', prototypeTargetId: null });
  assert.equal(boardObjectInput({ ...checkbox, shape: 'rounded-rectangle', text: 'é'.repeat(120) }).prototypeControl, 'checkbox');
  for (const patch of [
    { prototypeControl: 'radio' }, { prototypeControl: null }, { prototypeControl: { kind: 'checkbox' } },
    { type: 'frame' }, { type: 'ellipse' }, { shape: 'diamond' }, { text: '' }, { text: ' \u202e ' },
    { text: 'é'.repeat(121) }, { prototypeTargetId: last.id }, { mindMapParentId: first.id },
  ]) {
    assert.throws(() => boardObjectInput({ ...checkbox, ...patch }), { code: 'invalid_request' });
  }
  assert.throws(() => boardObjectInput({ ...checkbox, checked: true }), { code: 'invalid_request' });
  assert.throws(() => operationInput({ id: 'edit', kind: 'update', objectId: checkbox.id,
    patch: { prototypeControl: 'checkbox' } }), { code: 'invalid_request' });
  assert.deepEqual(boardObjectInput(hotspot), hotspot);
});

test('prototype lists renderable screens in board order, including nested screens', () => {
  const empty = { ...first, id: 'empty', h: 0 };
  const invalid = { ...first, id: 'overflow', x: Number.MAX_VALUE, w: Number.MAX_VALUE };
  assert.deepEqual(prototypeFrames([last, empty, hotspot, nested, invalid, first]).map(frame => frame.id), [last.id, nested.id, first.id]);
  assert.deepEqual(prototypeInteractions([empty, invalid, hotspot], empty.id), []);
});

test('declared frame owns cross-boundary interaction and clips it to screen percentages', () => {
  const clipped = { ...hotspot, x: 20, y: 20, w: 30, h: 60, frameParentId: nested.id };
  const outside = { ...clipped, id: 'outside', x: 135 };
  const tangent = { ...clipped, id: 'tangent', x: 130 };
  const invalidParent = { ...hotspot, id: 'wrong-parent', frameParentId: 'missing' };
  const board = [first, nested, last, clipped, outside, tangent, invalidParent];
  assert.deepEqual(prototypeInteractions(board, first.id), []);
  assert.deepEqual(prototypeInteractions(board, nested.id), [
    { kind: 'link', id: clipped.id, targetId: last.id, label: 'Continuer', left: 0, top: 20, width: 20, height: 80 },
  ]);
});

test('legacy interaction is assigned only to the smallest fully containing screen with stable ties', () => {
  const tied = { ...nested, id: 'autre-detail' };
  const partial = { ...hotspot, id: 'partial', x: 190, frameParentId: null };
  const placed = { ...hotspot, id: 'explicit', frameParentId: first.id };
  const board = [nested, first, last, hotspot, tied, partial, placed];
  assert.deepEqual(prototypeInteractions(board, first.id).map(item => item.id), [placed.id]);
  assert.deepEqual(prototypeInteractions(board, tied.id).map(item => item.id), [hotspot.id]);
  assert.deepEqual(prototypeInteractions(board.slice().reverse(), tied.id).map(item => item.id), [hotspot.id]);
  assert.deepEqual(prototypeInteractions(board, nested.id), []);
});

test('hotspots use bounded literal names and skip unavailable targets or blank footprints', () => {
  const literal = { ...hotspot, id: 'literal', text: '  <b>Suite</b>\u202e\n étape  ', frameParentId: first.id };
  const long = { ...literal, id: 'long-label', text: '😀'.repeat(150) };
  const document = { ...literal, id: 'document', type: 'document', text: 'monapp-document/1\n{"title":"privé"}' };
  const missing = { ...literal, id: 'unavailable', prototypeTargetId: 'missing-frame' };
  const ordinaryLink = { ...literal, id: 'ordinary-link', prototypeTargetId: null, linkUrl: 'https://example.test/' };
  const zero = { ...literal, id: 'zero', w: 0 };
  const noGeometry = { ...literal, id: 'nan', x: NaN };
  const invisible = { ...literal, id: 'hidden-source', opacity: 0 };
  const emptyText = { ...literal, id: 'empty-text', type: 'text', text: '   ' };
  const pen = { ...literal, id: 'pen', type: 'pen' };
  const labels = prototypeInteractions([first, last, missing, literal, zero, document, noGeometry, pen, invisible, long, emptyText, ordinaryLink], first.id);
  assert.deepEqual(labels.map(({ id, label }) => [id, label]), [
    [literal.id, '<b>Suite</b> étape'], [document.id, 'Ouvrir Destination'], [long.id, '😀'.repeat(120)],
  ]);
});

test('hotspot cap retains the topmost one hundred valid links in canvas order', () => {
  const links = Array.from({ length: 112 }, (_, index) => ({ ...hotspot, id: `link-${index}`, frameParentId: first.id }));
  const top = { ...links[0], layer: 3 };
  const invalid = { ...hotspot, id: 'invalid', prototypeTargetId: 'missing' };
  const actual = prototypeInteractions([first, invalid, last, top, ...links.slice(1)], first.id);
  assert.deepEqual(actual.map(({ id }) => id), [...links.slice(-99).map(({ id }) => id), top.id]);
});

test('overlapping hotspots match the canvas layer order while ties keep board order', () => {
  const top = { ...hotspot, id: 'top', frameParentId: first.id, layer: 5 };
  const low = { ...top, id: 'low', layer: -5 };
  const tied = { ...top, id: 'top-tied' };
  assert.deepEqual(prototypeInteractions([first, top, last, low, tied], first.id).map(({ id }) => id), ['low', 'top', 'top-tied']);
});

test('checkboxes and navigation share screen clipping, visibility, layer order and the cap', () => {
  const check = { id: 'check', type: 'rect', text: 'Confirmer <le choix>', prototypeControl: 'checkbox',
    x: 20, y: 20, w: 30, h: 60, frameParentId: nested.id, layer: 5 };
  const link = { ...hotspot, frameParentId: nested.id };
  const hidden = { ...check, id: 'hidden', opacity: 0 };
  const invalid = { ...check, id: 'invalid', shape: 'diamond', prototypeTargetId: last.id };
  const clipped = [first, nested, last, check, link, hidden, invalid];
  assert.deepEqual(prototypeInteractions(clipped, nested.id), [
    { kind: 'link', id: link.id, targetId: last.id, label: 'Continuer', left: 10, top: 20, width: 20, height: 20 },
    { kind: 'checkbox', id: check.id, label: check.text, left: 0, top: 20, width: 20, height: 80 },
  ]);
  assert.deepEqual(prototypeInteractions(clipped, first.id), []);
  const batch = Array.from({ length: 105 }, (_, index) => ({ ...(index % 2 ? link : check), id: `interaction-${index}`, layer: 0 }));
  assert.deepEqual(prototypeInteractions([first, nested, last, hidden, invalid, ...batch], nested.id)
    .map(({ id }) => id), batch.slice(-100).map(({ id }) => id));
});

test('a pending raster exposes only current matching incarnations and overlap order', () => {
  const lower = { kind: 'checkbox', id: 'lower', label: 'Case', incarnation: 4, left: 0, top: 0, width: 20, height: 20 };
  const upper = { kind: 'link', id: 'upper', label: 'Continuer', targetId: 'target', incarnation: 6, left: 10, top: 10, width: 20, height: 20 };
  const separate = { ...lower, id: 'detached', left: 50, top: 50 };
  const rendered = [lower, upper, separate];
  assert.deepEqual(currentPrototypeInteractions(rendered, [...rendered]), rendered);
  for (const current of [
    [upper, lower, separate],
    [{ ...lower, incarnation: 7 }, upper, separate],
    [lower, { ...upper, incarnation: 7 }, separate],
    [lower, { ...upper, left: 11 }, separate],
    [lower, { ...upper, targetId: 'other' }, separate],
    [lower, separate],
  ]) assert.deepEqual(currentPrototypeInteractions(rendered, current), [separate]);
});

test('clipboard creates destination before link and remaps independent two-way prototype interactions', () => {
  const forward = { ...hotspot, frameParentId: first.id, linkUrl: 'https://example.test/reference' };
  const backward = { ...hotspot, id: 'return', x: 430, prototypeTargetId: first.id, frameParentId: last.id, text: 'Retour' };
  const copies = copyObjects([forward, backward, last, first]);
  const find = object => copies.find(copy => copy.text === object.text);
  assert.equal(find(forward).prototypeTargetId, find(last).id);
  assert.equal(find(backward).prototypeTargetId, find(first).id);
  assert.equal(find(forward).frameParentId, find(first).id);
  assert.equal(find(backward).frameParentId, find(last).id);
  assert.equal(find(forward).linkUrl, forward.linkUrl);
  assert.ok(copies.indexOf(find(last)) < copies.indexOf(find(forward)));
  assert.ok(copies.indexOf(find(first)) < copies.indexOf(find(backward)));
  assert.ok(copies.indexOf(find(first)) < copies.indexOf(find(forward)));
  assert.ok(copies.indexOf(find(last)) < copies.indexOf(find(backward)));
});

test('clipboard detaches external, missing, or non-frame targets while preserving legacy fields', () => {
  const other = { ...hotspot, id: 'ordinary-shape', prototypeTargetId: undefined };
  delete other.prototypeTargetId;
  const stale = { ...hotspot, id: 'stale', prototypeTargetId: other.id };
  const index = new Map([hotspot, last, other].map(object => [object.id, object]));
  assert.equal(detachExternalLinks([hotspot], id => index.get(id))[0].prototypeTargetId, null);
  const encoded = objects => `MonApp/1\n${JSON.stringify(objects)}`;
  const emptyTransfer = { getData: () => '' };
  const decoded = readSelection(emptyTransfer, encoded([hotspot, stale, other]));
  assert.deepEqual(decoded.map(object => object.prototypeTargetId), [null, null, undefined]);
  assert.equal(copyObjects([hotspot])[0].prototypeTargetId, null);
  assert.ok(!Object.hasOwn(copyObjects([other])[0], 'prototypeTargetId'));
  assert.throws(() => readSelection(emptyTransfer, encoded([{ ...first, prototypeTargetId: last.id }, last])), /prototype invalide/u);
});
