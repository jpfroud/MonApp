import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carriesDraft } from '../../src/typing/open-drafts.ts';

test('un texte écrit reprend une saisie, telle quelle, par ligne ou rangée dans un tableau', () => {
  for (const [written, draft] of [[' secret ', 'secret'], ['b', 'a\nb'], ['é', 'e\u0301'], ['a\nb', 'a\r\nb'], ['canevif/table\n[["ab","c"]]', 'ab'], ['avant mon texte après', 'mon texte']]) {
    assert.equal(carriesDraft(written, draft), true, JSON.stringify([written, draft]));
  }
  for (const [written, draft] of [['', 'secret'], ['secret', ' '], ['table', 'ab'], ['canevif/table\n[["abc"]]', 'ab'], ['autre', 'mon texte']]) {
    assert.equal(carriesDraft(written, draft), false, JSON.stringify([written, draft]));
  }
});
