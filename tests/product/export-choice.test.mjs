import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportCommand, imageSize, keepExportChoice, lostSelection, offeredContents, offeredFormats, openingChoice, possibleChoice, rasterSize, readExportChoice } from '../../src/board-export/export-choice.ts';
import { drawnArea, movedArea, worldArea } from '../../src/board-export/export-area.ts';

const nothing = { selection: 0, drawnSelection: false, zones: 0, slides: true, editable: false, diagram: false };
const choice = { format: 'png', content: 'board', size: 'normal', fill: 'white' };

test('the window offers only what the board and the selection allow', () => {
  assert.deepEqual(offeredFormats(nothing), ['png', 'pdf', 'pptx', 'svg', 'csv', 'json']);
  assert.deepEqual(offeredContents('pdf', nothing), ['board', 'part']);
  assert.deepEqual(offeredContents('pdf', { ...nothing, selection: 2, drawnSelection: true, zones: 3 }), ['board', 'selection', 'part', 'zones']);
  // Une sélection qui ne se dessine pas s’écrit encore en CSV.
  assert.deepEqual(offeredContents('svg', { ...nothing, selection: 2 }), ['board', 'part']);
  assert.deepEqual(offeredContents('csv', { ...nothing, selection: 2 }), ['board', 'selection', 'part']);
});

test('a choice that no longer fits falls back to one the window shows', () => {
  assert.deepEqual(possibleChoice({ ...choice, format: 'visio', content: 'selection' }, nothing), choice);
  assert.deepEqual(possibleChoice({ ...choice, format: 'pdf', content: 'zones', fill: 'transparent' }, nothing), { ...choice, format: 'pdf' });
  assert.equal(exportCommand('pdf', 'selection', true), 'Exporter les zones sélectionnées en PDF');
  assert.equal(exportCommand('pptx', 'zones'), 'Exporter les zones en PowerPoint');
});

test('a wanted selection never widens to the whole board', () => {
  const selected = { ...nothing, selection: 1, drawnSelection: true, zones: 2, editable: true };
  for (const format of ['json', 'pptx-editable']) {
    assert.deepEqual(openingChoice({ ...choice, format }, { content: 'selection' }, selected), { ...choice, content: 'selection' });
  }
  assert.equal(openingChoice({ ...choice, format: 'svg' }, { content: 'selection' }, selected).format, 'svg');
  assert.equal(openingChoice({ ...choice, format: 'json' }, undefined, selected).format, 'json');
  assert.equal(lostSelection({ ...choice, content: 'selection' }, selected), false);
  assert.equal(lostSelection({ ...choice, content: 'selection' }, nothing), true);
  assert.equal(lostSelection(choice, nothing), false);
});

test('an image keeps its shape and stops at the announced side', context => {
  // La mémoire annoncée décide du plus grand côté : l’essai la fixe au lieu de dépendre de la machine.
  const announced = memory => Object.defineProperty(navigator, 'deviceMemory', { configurable: true, value: memory });
  context.after(() => { delete navigator.deviceMemory; });
  announced(8);
  const at = (name, w, h) => { const { width, height } = rasterSize({ w, h }, imageSize(name).side, imageSize(name).scale); return [width, height]; };
  assert.deepEqual(at('normal', 1000, 500), [2000, 1000]);
  assert.deepEqual(at('high', 1000, 500), [4000, 2000]);
  assert.deepEqual(at('high', 40_000, 10_000), [14_000, 3500]);
  announced(4);
  assert.deepEqual(at('high', 40_000, 10_000), [8192, 2048]);
  announced(undefined);
  assert.deepEqual(at('high', 40_000, 10_000), [8192, 2048]);
  assert.deepEqual(at('normal', 100_000, 1), [4096, 1]);
});

test('the last choice returns, without a selection or a framed part, and a damaged one is ignored', context => {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } });
  context.after(() => previous ? Object.defineProperty(globalThis, 'localStorage', previous) : delete globalThis.localStorage);
  assert.deepEqual(readExportChoice(), choice);
  keepExportChoice({ format: 'pdf', content: 'zones', size: 'high', fill: 'board' });
  assert.deepEqual(readExportChoice(), { format: 'pdf', content: 'zones', size: 'high', fill: 'board' });
  keepExportChoice({ format: 'svg', content: 'part', size: 'high', fill: 'white' });
  assert.equal(readExportChoice().content, 'board');
  for (const damaged of ['{', 'null', '{"format":"exe","content":1,"size":[],"fill":{}}']) {
    store.set([...store.keys()][0], damaged);
    assert.deepEqual(readExportChoice(), choice);
  }
});

test('a framed part stays on the surface and lands where the board shows it', () => {
  const surface = { width: 1000, height: 600 };
  assert.deepEqual(drawnArea({ x: 700, y: 500 }, { x: 1200, y: -40 }, surface), { x: 700, y: 0, w: 300, h: 500 });
  assert.deepEqual(movedArea({ x: 900, y: 10, w: 100, h: 50 }, [16, -16], false, surface), { x: 900, y: 0, w: 100, h: 50 });
  assert.deepEqual(movedArea({ x: 900, y: 10, w: 100, h: 50 }, [-200, 16], true, surface), { x: 900, y: 10, w: 16, h: 66 });
  assert.deepEqual(worldArea({ x: 500, y: 300, w: 200, h: 100 }, surface, { x: 40, y: -20, zoom: 2 }), { x: 40, y: -20, w: 100, h: 50 });
});
