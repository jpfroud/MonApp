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
  assert.ok(wrapped.size === 25.75 && wrapped.offset > 0);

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
  assert.deepEqual(phrase.lines, ['C’est quand', 'même pas', 'mal']);
  assert.equal(phrase.size, 20.5);
});

test('automatic sizing still wraps when keeping a word whole makes it too small for the note', () => {
  assert.deepEqual(stickyTextLayout({ ...note, w: 92, h: 80 }, 'Destination').lines, ['Destination']);
  const word = 'antidisestablishmentarianism';
  for (const [w, h, size] of [[92, 80, 12.75], [152, 128, 20.5], [350, 250, 40.25]]) {
    const long = stickyTextLayout({ ...note, w, h }, word);
    assert.ok(long.lines.length > 1);
    assert.equal(long.size, size);
    assert.equal(long.lines.join(''), word);
  }
});

test('automatic sizing keeps the existing line breaks for an unspaced Han label', () => {
  const layout = stickyTextLayout({ ...note, w: 100, h: 200 }, '你好世界你好世界你好世界');
  assert.deepEqual(layout.lines, ['你好世界你好世界你', '好世界']);
  assert.equal(layout.size, 16);
});

test('short notes share one automatic size, a fifth of the note per line, whatever they say', () => {
  for (const [w, h] of [[80, 80], [160, 160], [320, 320], [240, 160], [160, 400]]) {
    const layouts = ['Oui', 'Et de 3', 'Coucou, voici un texte'].map((text, index) => stickyTextLayout({ ...note, id: `court-${index}`, w, h }, text));
    for (const { size, leading } of layouts) {
      assert.equal(size, layouts[0].size, `${w} × ${h}`);
      const share = leading / Math.min(w, h);
      assert.ok(share <= 1 / 5 && share > 0.19, `${w} × ${h} : ${share}`);
    }
  }
  const round = stickyTextLayout({ ...note, id: 'rond', w: 160, h: 160, shape: 'ellipse' }, 'Oui');
  const tagged = stickyTextLayout({ ...note, id: 'étiquette', w: 160, h: 160, tags: ['À revoir'] }, 'Oui');
  assert.deepEqual([round.size, tagged.size], [25.75, 25.75]);
});

test('the cap leaves long text and a chosen size alone', () => {
  const square = { ...note, w: 160, h: 160 };
  const long = stickyTextLayout(square, 'Relire et compléter les étapes avec le groupe avant la publication de vendredi matin.');
  assert.ok(long.size < 20 && long.lines.length * long.leading <= long.height);
  assert.equal(stickyTextLayout({ ...square, fontSize: 60 }, 'Oui').size, 60);
  // Une très grande note garde la limite d’avant.
  assert.equal(stickyTextLayout({ ...note, w: 1200, h: 1200 }, 'Oui').size, 96);
});
