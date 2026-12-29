import { serializeTableText } from '../../server/table-text.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canCopyPlainText, readClipboardScene, selectionPlainText } from '../../src/clipboard.ts';

const note = (text, x = 0, y = 0) => ({ type: 'sticky', text, x, y, w: 100, h: 80 });

test('plain text orders labels by top then left without changing the selection or including metadata', () => {
  const title = Object.freeze({ ...note('Décisions', 50, -20), type: 'text', fontWeight: 'bold', fontSize: 30 });
  const paragraph = { ...note('A\r\nB\tC\u2028D\u2029E\u0085F\u0000G', -40, 100), type: 'text' };
  const last = { ...note('Été ☀️', 20, 100), tags: ['Secret'], linkUrl: 'https://example.test/guide', locked: true };
  const selection = Object.freeze([last, paragraph, title, note(undefined), note('Même place'), note('  Deux  mots  ')]);
  assert.equal(selectionPlainText(selection), 'Décisions\n\nMême place\n  Deux  mots  \nA B C D E F G\nÉté ☀️');
  assert.equal(selectionPlainText([last]), 'Été ☀️');
});

test('copied labels cannot be mistaken for a native selection when pasted back', () => {
  const plain = { getData: () => '' };
  for (const second of ['Projet', '[{"id":"nouveau","type":"rect","x":0,"y":0,"w":10,"h":10}]']) {
    const text = selectionPlainText([note('Canevif/1'), note(second)]);
    for (const eol of ['\n', '\r\n']) assert.equal(readClipboardScene(plain, text.replace('\n', eol)), undefined);
    assert.equal(text, "'Canevif/1\n" + second);
  }
  assert.equal(selectionPlainText([note('Canevif/1')]), 'Canevif/1');
  assert.equal(selectionPlainText([note('Projet'), note('Canevif/1')]), 'Projet\nCanevif/1');
});

test('clipboard lines cannot introduce new cells, join later rows with quotes, or start a formula', () => {
  for (const prefix of ['=', '+', '-', '@', '＝', '＋', '－', '＠']) {
    assert.equal(selectionPlainText([note('\t \u200B' + prefix + '1')]), "'  \u200B" + prefix + '1');
    assert.equal(selectionPlainText([note('\u2060' + prefix + '1')]), "'\u2060" + prefix + '1');
  }
  assert.equal(selectionPlainText([note('A\n\t=1'), note('"tableur'), note('fin"')]), "A =1\n'\"tableur\nfin\"");
  assert.equal(selectionPlainText([note('Résumé, « A » et "B"')]), 'Résumé, « A » et "B"');
});

test('ineligible selections fail as a whole, empty rows and the normal clipboard bounds are respected', () => {
  for (const selection of [[], [note('\t ')], [note('oui'), { ...note('confidentiel'), opacity: 0 }],
    [note('oui'), { ...note('non'), type: 'pen' }]]) {
    assert.equal(canCopyPlainText(selection), false);
    assert.throws(() => selectionPlainText(selection));
  }
  assert.equal(selectionPlainText([note('A'), note('')]), 'A\n');
  assert.throws(() => selectionPlainText(Array.from({ length: 2001 }, () => note('A'))), /2\s?000 objets/u);
});


test('native shape labels share the same ordered and spreadsheet-safe text copy', () => {
  const rect = { ...note('Décision\n=2', -100, -90), type: 'rect', shape: 'diamond', linkUrl: 'https://example.test/secret' };
  const ellipse = { ...note('=RISK', 100, -90), type: 'ellipse', rotation: 20, rotationActive: true };
  const empty = { ...note('', 65, 20), type: 'rect' };
  const text = { ...note('Résumé', -80, 20), type: 'text' };
  assert.equal(canCopyPlainText([empty, ellipse, text, rect]), true);
  assert.equal(selectionPlainText([empty, ellipse, text, rect]), "Décision =2\n'=RISK\nRésumé\n");
  assert.equal(canCopyPlainText([{ ...rect, opacity: 0 }, ellipse]), false);
});

test('tables, areas and task cards are copied too, with one tab between cells', () => {
  const table = { ...note(serializeTableText([['Nom', 'Total'], ['=A1', 'deux\nlignes']]), 0, 50), type: 'table' };
  const area = { ...note('Atelier', 0, 0), type: 'frame' };
  const card = { ...note('Relire', 0, 100), type: 'card' };
  assert.equal(canCopyPlainText([card]), true);
  assert.equal(selectionPlainText([card, table, area]), "Atelier\nNom\tTotal\n'=A1\tdeux lignes\nRelire");
});
