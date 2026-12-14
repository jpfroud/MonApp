import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stickyTextLayout } from '../../src/sticky-text-layout.ts';

const note = { id: 'note', type: 'sticky', text: 'C’est quand même pas mal', x: 45, y: 80, w: 188, h: 160 };
const withoutWhitespace = text => text.replace(/\s/gu, '');

test('automatic sticky typography sizes and centers all paragraphs, including a long word', () => {
  const short = stickyTextLayout(note);
  assert.ok(short.size > 17 && short.offset > 0);
  assert.equal(short.align, 'center');
  assert.equal(withoutWhitespace(short.lines.join('')), withoutWhitespace(note.text));
  const text = 'Compte rendu : antidisestablishmentarianism\nRelire et compléter les étapes.\nValidation du groupe avant publication.';
  const longer = stickyTextLayout(note, text);
  assert.ok(longer.size < short.size);
  assert.ok(longer.lines.length * longer.leading <= longer.height + 0.001);
  assert.equal(withoutWhitespace(longer.lines.join('')), withoutWhitespace(text));
  assert.ok(stickyTextLayout({ ...note, w: 110, h: 95 }).size < short.size);
});

test('sticky layout retains manual typography and allots room for tags independent of position', () => {
  const manual = { ...note, tags: ['À revoir'], fontSize: 24, textAlign: 'right' };
  const layout = stickyTextLayout(manual);
  assert.equal(layout.size, 24);
  assert.equal(layout.align, 'right');
  assert.equal(stickyTextLayout({ ...manual, x: -256, y: 712 }), layout);
  assert.ok(layout.height < stickyTextLayout({ ...manual, tags: [] }).height);
  const short = stickyTextLayout(note);
  const tagged = stickyTextLayout({ ...note, tags: ['À revoir'] });
  assert.ok(tagged.size <= short.size);
  assert.ok(tagged.lines.length * tagged.leading <= tagged.height + 0.001);
});

test('automatic sizing keeps ordinary words intact and can still wrap an exceptionally long token', () => {
  const phrase = 'Nouvelle idée';
  const wrapped = stickyTextLayout(note, phrase);
  assert.deepEqual(wrapped.lines, ['Nouvelle', 'idée']);
  assert.ok(wrapped.size > 30 && wrapped.offset > 0);

  const text = 'https://example.test/' + 'a'.repeat(68);
  const long = stickyTextLayout(note, text);
  assert.ok(long.size >= 12);
  assert.ok(long.lines.length > 1);
  assert.equal(long.lines.join(''), text);

  const manual = stickyTextLayout({ ...note, fontSize: 41.25 }, phrase);
  assert.equal(manual.size, 41.25);
  assert.equal(withoutWhitespace(manual.lines.join('')), withoutWhitespace(phrase));
});

test('a single ordinary word stays readable on one line on a standard sticky', () => {
  const standard = { ...note, w: 152, h: 128 };
  for (const word of ['Destination', 'Priorisation']) {
    const layout = stickyTextLayout(standard, word);
    assert.deepEqual(layout.lines, [word]);
    assert.ok(layout.size >= 19 && layout.offset > 0);
  }
  const phrase = stickyTextLayout(standard);
  assert.deepEqual(phrase.lines, ['C’est', 'quand même', 'pas mal']);
  assert.ok(phrase.size >= 23);
});

test('automatic sizing still wraps when keeping a word whole makes it too small for the note', () => {
  const small = stickyTextLayout({ ...note, w: 92, h: 80 }, 'Destination');
  assert.ok(small.lines.length > 1 && small.size >= 20);
  assert.equal(small.lines.join(''), 'Destination');
  const word = 'antidisestablishmentarianism';
  for (const [w, h] of [[152, 128], [350, 250]]) {
    const long = stickyTextLayout({ ...note, w, h }, word);
    assert.ok(long.lines.length > 1 && long.size >= 20);
    assert.equal(long.lines.join(''), word);
  }
});

test('automatic sizing keeps the existing line breaks for an unspaced Han label', () => {
  const layout = stickyTextLayout({ ...note, w: 100, h: 200 }, '你好世界');
  assert.deepEqual(layout.lines, ['你好世', '界']);
  assert.equal(layout.size, 45.75);
});
