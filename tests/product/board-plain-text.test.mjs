import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canCopyPlainText, selectionPlainText } from '../../src/clipboard.ts';

const note = (text, x = 0, y = 0) => ({ type: 'sticky', text, x, y, w: 100, h: 80 });

test('plain text orders labels by top then left without changing the selection or including metadata', () => {
  const title = Object.freeze({ ...note('Décisions', 50, -20), type: 'text', fontWeight: 'bold', fontSize: 30 });
  const paragraph = { ...note('A\r\nB\tC\u2028D\u2029E\u0085F\u0000G', -40, 100), type: 'text' };
  const last = { ...note('Été ☀️', 20, 100), tags: ['Secret'], linkUrl: 'https://example.test/guide', locked: true };
  const selection = Object.freeze([last, paragraph, title, note(undefined), note('Même place'), note('  Deux  mots  ')]);
  assert.equal(selectionPlainText(selection), 'Décisions\n\nMême place\n  Deux  mots  \nA B C D E F G\nÉté ☀️');
  assert.equal(selectionPlainText([last]), 'Été ☀️');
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
    [note('oui'), { ...note('non'), type: 'rect' }]]) {
    assert.equal(canCopyPlainText(selection), false);
    assert.throws(() => selectionPlainText(selection));
  }
  assert.equal(selectionPlainText([note('A'), note('')]), 'A\n');
  assert.throws(() => selectionPlainText(Array.from({ length: 201 }, () => note('A'))), /200 objets/);
});
