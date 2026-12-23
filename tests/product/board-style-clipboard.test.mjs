import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardStylePatch, copyBoardObjectStyle } from '../../src/board-style-clipboard.ts';

function object(type, fields = {}) {
  return { type, id: 'object', x: 10, y: 20, w: 90, h: 65, ...fields };
}

test('captures the actual defaults and legacy text and contour colors', () => {
  const text = object('text', { color: '#314789', fill: '#eee', stroke: '#aaa', strokeWidth: 5 });
  assert.deepEqual(copyBoardObjectStyle(text), {
    kind: 'text', textColor: '#314789', fontSize: 23, fontWeight: 'normal', fontStyle: 'normal', textAlign: 'left', opacity: 1,
  });
  assert.deepEqual(copyBoardObjectStyle(object('ellipse', { color: '#998844', opacity: 0 })), {
    kind: 'shape', textColor: '#29263d', fontSize: null, fontWeight: 'normal', fontStyle: 'normal', textAlign: 'left', opacity: 0,
    fill: '#fff', stroke: '#998844', strokeWidth: 1.8,
  });
  assert.equal(copyBoardObjectStyle(object('rect')).stroke, '#8065e9');
});

test('copies only style changes, even when the source is subsequently edited', () => {
  const source = object('rect', {
    id: 'source', shape: 'triangle', text: 'Original', color: '#456', textColor: '#123', fontSize: 21,
    fontWeight: 'bold', fontStyle: 'italic', textAlign: 'right', opacity: 0.4, fill: '#ddd', stroke: '#987', strokeWidth: 0,
    tags: ['Garder'], layer: 32, locked: true, frameParentId: 'frame', linkUrl: 'https://example.test/',
  });
  const sample = copyBoardObjectStyle(source);
  source.fontSize = 99;
  const target = object('ellipse', { id: 'target', shape: 'diamond', text: 'Cible', color: '#fff', fill: '#DDDDDD',
    linkUrl: 'https://example.test/target', groupId: 'target-group', frameParentId: 'target-frame' });
  const patch = boardStylePatch(sample, target);
  assert.deepEqual(patch, {
    textColor: '#123', fontSize: 21, fontWeight: 'bold', fontStyle: 'italic', textAlign: 'right', opacity: 0.4, stroke: '#987', strokeWidth: 0,
  });
  assert.equal(boardStylePatch(sample, { ...target, ...patch }), null);
});

test('only typographic and opacity fields cross between text and shapes', () => {
  const sourceShape = copyBoardObjectStyle(object('rect', { color: '#f12', fill: '#f77', textColor: '#24a', opacity: 0.2 }));
  const text = object('text', { color: '#141', text: 'Le texte reste', fontWeight: 'bold' });
  assert.deepEqual(boardStylePatch(sourceShape, text), { fontSize: 17, fontWeight: 'normal', textColor: '#24a', opacity: 0.2 });
  const targetShape = object('ellipse', { stroke: '#fff', strokeWidth: 3 });
  assert.deepEqual(boardStylePatch(copyBoardObjectStyle(text), targetShape), {
    fontSize: 23, fontWeight: 'bold', textColor: '#141',
  });
  for (const type of ['card', 'image', 'frame', 'document']) {
    assert.equal(copyBoardObjectStyle(object(type)), null);
    assert.equal(boardStylePatch(sourceShape, object(type)), null);
  }
  assert.equal(boardStylePatch(sourceShape, object('connector')), null);
  assert.equal(boardStylePatch(sourceShape, object('sticky')), null);
});

test('copies the effective native connection style and keeps labels, attachments and coordinates private to their target', () => {
  const source = object('arrow', { id: 'sample', text: 'Source', fromId: 'one', toId: 'two', lineRoute: 'curve', linePattern: 'dashed',
    lineStartArrow: 'arrow', lineEndArrow: 'none', color: '#123', strokeWidth: 4, fontSize: 24, fontWeight: 'bold', fontStyle: 'italic',
    textColor: '#456', opacity: 0.6 });
  const sample = copyBoardObjectStyle(source);
  assert.deepEqual(sample, { kind: 'connection', lineRoute: 'curve', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none',
    startTip: null, endTip: null, dashGap: null,
    stroke: '#123', strokeWidth: 4, textColor: '#456', fontSize: 24, fontWeight: 'bold', fontStyle: 'italic', opacity: 0.6 });
  const target = object('connector', { id: 'target', text: 'Cible', fromId: 'three', toId: 'four', lineAnchors: 'outline', color: '#abc' });
  const patch = boardStylePatch(sample, target);
  assert.deepEqual(patch, { lineRoute: 'curve', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none',
    stroke: '#123', strokeWidth: 4, textColor: '#456', fontSize: 24, fontWeight: 'bold', fontStyle: 'italic', opacity: 0.6 });
  assert.equal(boardStylePatch(sample, { ...target, ...patch }), null);
  assert.equal(boardStylePatch(sample, object('text')), null);
  assert.equal(copyBoardObjectStyle({ ...target, cardDependency: {} }), null);
  assert.deepEqual(copyBoardObjectStyle(object('line', { opacity: 0, strokeWidth: 0 })), { kind: 'connection', lineRoute: 'straight', linePattern: 'solid',
    lineStartArrow: 'none', lineEndArrow: 'none', startTip: null, endTip: null, dashGap: null, stroke: '#8065e9', strokeWidth: 0, fontSize: 15, fontWeight: 'normal', fontStyle: 'normal',
    textColor: '#29263d', opacity: 0 });
});

test('sticky samples retain automatic text size and border mode without importing their shape or content', () => {
  const source = object('sticky', { color: '#bde9e1', strokeWidth: 0, textAlign: 'left', textColor: '#123456',
    text: 'Original', shape: 'ellipse', tags: ['Garder'], opacity: 0.4 });
  const sample = copyBoardObjectStyle(source);
  assert.deepEqual(sample, { kind: 'sticky', fill: '#bde9e1', stroke: null, strokeWidth: 0,
    opacity: 0.4, fontSize: null, fontWeight: 'normal', fontStyle: 'normal', textAlign: 'left', textColor: '#123456' });
  const target = object('sticky', { text: 'Copie', shape: 'rectangle', fill: '#BDE9E1', stroke: '#456789',
    strokeWidth: 2, fontSize: 24, fontWeight: 'bold', fontStyle: 'italic', tags: ['Conserver'] });
  assert.deepEqual(boardStylePatch(sample, target), { stroke: null, strokeWidth: 0, fontSize: null,
    fontWeight: 'normal', fontStyle: 'normal', textAlign: 'left', textColor: '#123456', opacity: 0.4 });
  assert.equal(boardStylePatch(sample, object('text')), null);
  assert.equal(boardStylePatch(copyBoardObjectStyle(object('sticky')), object('sticky', { fill: '#fff1a5', strokeWidth: 1 })), null);
});

test('recognizes equivalent color encodings and preserves explicit zero opacity or stroke', () => {
  const accent = copyBoardObjectStyle(object('ellipse', { opacity: 0, stroke: '#aAbBccFF', fill: '#ffe8', strokeWidth: 0 }));
  const equivalent = object('rect', { opacity: 0, stroke: '#abc', fill: '#ffffee88', strokeWidth: 0 });
  assert.equal(boardStylePatch(accent, equivalent), null);
  assert.deepEqual(boardStylePatch(accent, { ...equivalent, opacity: undefined, strokeWidth: 2 }), { opacity: 0, strokeWidth: 0 });
  assert.equal(boardStylePatch(copyBoardObjectStyle(object('rect')), object('rect', { fill: '#ffffff', strokeWidth: 1.8 })), null);
});

test('matches board-surface ink and centered BPMN labels while preserving the target shape', () => {
  const text = object('text');
  const gate = object('rect', { shape: 'bpmn-exclusive' });
  const task = object('rect', { shape: 'bpmn-task' });
  const style = copyBoardObjectStyle(gate, 'night');
  assert.equal(style.textColor, '#f2f6fc');
  assert.equal(style.textAlign, 'center');
  assert.equal(copyBoardObjectStyle(text, 'night').textColor, '#f2f6fc');
  assert.equal(copyBoardObjectStyle(task, 'night').textColor, '#29263d');
  assert.equal(copyBoardObjectStyle({ ...gate, textColor: '#112233' }, 'night').textColor, '#112233');
  assert.deepEqual(boardStylePatch(style, text, 'night'), { fontSize: 17, textAlign: 'center' });
  assert.deepEqual(boardStylePatch(style, task, 'night'), { textColor: '#f2f6fc' });
});

test('une taille automatique copiée reste automatique sur une forme', () => {
  const automatic = copyBoardObjectStyle(object('rect', { text: 'Bref' }));
  const wordy = object('rect', { text: 'Un texte long qui doit rester visible en entier dans sa forme', fontSize: 32 });
  assert.equal(boardStylePatch(automatic, wordy).fontSize, null);
  assert.equal(boardStylePatch(automatic, object('ellipse', { text: 'Une autre' }))?.fontSize, undefined);
  // Un nœud de carte mentale ne s’ajuste pas : il reçoit la taille de base.
  assert.equal(boardStylePatch(automatic, object('rect', { mindMapParentId: 'racine', fontSize: 32 })).fontSize, 17);
});
