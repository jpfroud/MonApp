import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldText } from '../../server/fold-text.mjs';

test('accents, ligatures, apostrophes and spaces fold to one searchable form', () => {
  for (const [typed, written] of [['l\'equipe', 'L’Équipe'], ['coeur', 'Cœur'], ['ex aequo', 'EX ÆQUO'], ['10 h', '10\u00a0h'], ['a b', 'a\nb'], ['prix ?', 'Prix\u202f?']]) {
    assert.equal(foldText(typed), foldText(written));
  }
});

test('every writing system: what a keyboard leaves out is forgiven, what makes the word is not', () => {
  for (const [typed, written] of [['da nang', 'Đà Nẵng'], ['lodz', 'ŁÓDŹ'], ['malmo oresund', 'Malmö Øresund'], ['strasse', 'Straße'], ['istanbul isik', 'İstanbul Işık'],
    ['محمد', 'مُحَمَّد'], ['کتاب', 'كتاب'], ['שלום', 'שָׁלוֹם'], ['елка', 'Ёлка'], ['εργας', 'ΕΡΓΑΣ'], ['abc123', 'ＡＢＣ１２３'], ['ガギグ', 'ｶﾞｷﾞｸﾞ'], ['❤', '❤️']]) {
    assert.equal(foldText(typed), foldText(written), written);
  }
  // Les voyelles du hindi et du thaï sont des marques, mais changent le mot : « cœur » n’est pas « groupe ».
  assert.notEqual(foldText('दिल'), foldText('दल'));
  assert.notEqual(foldText('ที่'), foldText('ทา'));
  assert.ok(foldText('한국어').includes(foldText('하')), 'a syllable being typed');
});
