// Où une ligne se coupe dans une écriture sans espaces : ni un mot latin coupé en deux, ni une ponctuation seule au bord.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unspacedPieces, wordPieces } from '../../src/word-breaks.ts';

test('Chinese and Japanese break between signs, never before a closing sign nor after an opening one', () => {
  for (const [text, pieces] of [
    ['我们使用PowerPoint进行演示，然后（非常）重要！', '我|们|使|用|PowerPoint|进|行|演|示，|然|后|（非|常）|重|要！'],
    ['「全体会議」を開きます。', '「全|体|会|議」|を|開|き|ま|す。'],
    ['チェックしてコーヒー……', 'チェッ|ク|し|て|コー|ヒー……'],
    ['2026年1月、￥1,200', '2026|年|1|月、|￥1,200'],
    ['他说——“好”', '他|说|——“好”'],
  ]) {
    assert.equal(wordPieces(text).join('|'), pieces);
    assert.equal(wordPieces(text).join(''), text);
  }
});

test('the other languages keep their words whole', () => {
  for (const word of ['PowerPoint', 'étudiant·e·s', '진행하겠습니다', 'अगले', 'الاجتماع', 'https://a-b.example/c', '👨‍👩‍👧‍👦']) assert.deepEqual(wordPieces(word), [word]);
  assert.deepEqual(wordPieces('peut-être'), ['peut-', 'être']);
  assert.deepEqual(unspacedPieces('peut-être'), ['peut-être']);
});
