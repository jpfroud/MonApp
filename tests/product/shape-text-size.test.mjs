import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shapeLabelFontSize } from '../../src/board-rich-text-canvas.ts';
import { copyBoardObjectStyle } from '../../src/board-style-clipboard.ts';
import { textStyle } from '../../src/canvas-object-style.ts';
import { hidesText, plainCanvasLines } from '../../src/plain-text-lines.ts';
import { shapeLabelArea, shapeLabelInset } from '../../src/shape-geometry.ts';
import { smallestShapeTextSize } from '../../src/shape-text-size.ts';

const shape = values => ({ id: 'forme', type: 'rect', shape: 'rounded-rectangle', x: 0, y: 0, w: 184, h: 104, text: '', ...values });

function shown(object) {
  const { fontSize, padding } = textStyle(object);
  const area = shapeLabelArea(object), inset = shapeLabelInset(area, padding) * 2;
  const box = { width: area.box.w - inset, height: area.box.h - inset };
  return plainCanvasLines(object.text, box, fontSize * 1.35, value => [...value].length * fontSize * 0.55);
}

test('un texte court garde sa taille habituelle dans une forme', () => {
  assert.equal(textStyle(shape({ text: 'Accueil' })).fontSize, 17);
  assert.equal(textStyle(shape()).fontSize, 17);
});

for (const [name, values] of [['rectangle', {}], ['losange', { shape: 'diamond' }], ['ellipse', { type: 'ellipse', shape: 'ellipse' }]]) {
  test(`un texte trop long rétrécit pour se voir en entier : ${name}`, () => {
    const object = shape({ ...values, text: 'Le dossier est-il complet et signé par toutes les parties ?' });
    const { fontSize } = textStyle(object);
    assert.ok(fontSize < 17 && fontSize >= smallestShapeTextSize, String(fontSize));
    assert.equal(hidesText(object.text, shown(object)), false);
    assert.deepEqual(shown(object).join(' ').split(' '), object.text.split(' '), 'aucun mot n’est coupé');
  });
}

test('une taille choisie ne change pas, et ce qui dépasse est reconnu', () => {
  const object = shape({ fontSize: 32, text: 'Le dossier est-il complet et signé par toutes les parties ?' });
  assert.equal(textStyle(object).fontSize, 32);
  assert.equal(hidesText(object.text, shown(object)), true);
});

test('le texte d’un nœud de carte mentale et celui d’un symbole BPMN gardent leur taille', () => {
  const text = 'Un texte assez long pour ne jamais tenir dans une forme aussi petite que celle-ci, même sur trois lignes';
  assert.equal(textStyle(shape({ text, mindMapParentId: null })).fontSize, 17);
  assert.equal(textStyle(shape({ text, shape: 'bpmn-exclusive' })).fontSize, 17);
});

test('une taille réduite pour tenir ne se copie pas avec le style', () => {
  const object = shape({ text: 'Le dossier est-il complet et signé par toutes les parties ?' });
  assert.equal(copyBoardObjectStyle(object).fontSize, null);
});

test('le PowerPoint reprend la taille peinte quand le gras prend plus de place', () => {
  const text = 'Le dossier est-il complet et signé par toutes les parties ?\nReprendre chaque pièce';
  const object = shape({ text });
  const format = { version: 1, label: { basis: text, runs: [], list: [{ start: 0, kind: 'ordered', depth: 3 }, { start: text.indexOf('\n') + 1, kind: 'ordered', depth: 3 }] } };
  assert.ok(shapeLabelFontSize(object, format) < textStyle(object).fontSize);
  assert.equal(shapeLabelFontSize(object), textStyle(object).fontSize);
  assert.equal(shapeLabelFontSize({ ...object, fontSize: 24 }, format), 24);
});
