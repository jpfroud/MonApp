import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldText } from '../../server/fold-text.mjs';

test('accents, ligatures, apostrophes and spaces fold to one searchable form', () => {
  for (const [typed, written] of [['l\'equipe', 'L’Équipe'], ['coeur', 'Cœur'], ['ex aequo', 'EX ÆQUO'], ['10 h', '10\u00a0h'], ['a b', 'a\nb'], ['prix ?', 'Prix\u202f?']]) {
    assert.equal(foldText(typed), foldText(written));
  }
});
