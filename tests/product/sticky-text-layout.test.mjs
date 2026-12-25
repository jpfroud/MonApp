import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stickyTextLayout } from '../../src/sticky-text-layout.ts';
import { convertedTextSize, shapeLabelOverflows, stickyLabelFontSize } from '../../src/board-rich-text-canvas.ts';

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
  assert.equal(phrase.size, 20.6);
});

test('automatic sizing still wraps when keeping a word whole makes it too small for the note', () => {
  assert.deepEqual(stickyTextLayout({ ...note, w: 92, h: 80 }, 'Destination').lines, ['Destination']);
  const word = 'antidisestablishmentarianism';
  for (const [w, h, size] of [[92, 80, 12.875], [152, 128, 20.6], [350, 250, 40.234375]]) {
    const long = stickyTextLayout({ ...note, w, h }, word);
    assert.ok(long.lines.length > 1);
    assert.equal(long.size, size);
    assert.equal(long.lines.join(''), word);
  }
});

test('automatic sizing keeps the existing line breaks for an unspaced Han label', () => {
  const layout = stickyTextLayout({ ...note, w: 100, h: 200 }, '你好世界你好世界你好世界');
  // Une note haute donne plus de place à ses lignes : la seconde se remplit au lieu de laisser trois signes seuls.
  assert.deepEqual(layout.lines, ['你好世界你好世', '界你好世界']);
  assert.ok(layout.size > 19);
});

test('short notes share one automatic size, a fifth of the note per line, whatever they say', () => {
  for (const [w, h, most = 1 / 5] of [[80, 80], [160, 160], [320, 320], [240, 160], [800 / 3, 160], [160, 400, 0.25], [700, 83, 0.58], [500, 180, 1 / 3]]) {
    const layouts = ['Oui', 'Et de 3', 'Coucou, voici un texte'].map((text, index) => stickyTextLayout({ ...note, id: `court-${index}`, w, h }, text));
    for (const { size, leading } of layouts) {
      assert.equal(size, layouts[0].size, `${w} × ${h}`);
      const share = leading / Math.min(w, h);
      assert.ok(share <= most + 1e-9 && share > most * 0.95, `${w} × ${h} : ${share}`);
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
  // Une très grande note suit la même règle que les autres.
  assert.equal(stickyTextLayout({ ...note, w: 1200, h: 1200 }, 'Oui').size, 25.75 * 1200 / 160);
});

const sentences = ['Oui', 'C’est quand même pas mal', 'Relire et compléter les étapes avec le groupe avant vendredi', 'antidisestablishmentarianism',
  'Compte rendu :\n\nValidation du groupe !', 'Un texte bien plus long. '.repeat(30)];
const styled = text => ({ version: 1, label: { basis: text, runs: [{ start: 0, end: 3, bold: true }] } });

test('a note pulled in its proportions keeps its lines, and its text grows with it without a step', () => {
  for (const shape of [{ w: 160, h: 160 }, { w: 800 / 3, h: 160 }, { w: 160, h: 160, shape: 'ellipse' }, { w: 160, h: 160, tags: ['À revoir', 'Mardi'] },
    { w: 700, h: 83 }, { w: 83, h: 420, tags: ['À revoir'] }]) for (const text of sentences) {
    const source = { ...note, ...shape, text };
    const first = stickyTextLayout(source), rich = stickyLabelFontSize(source, styled(text));
    for (let scale = 0.1; scale < 8; scale *= 1.017) {
      const pulled = { ...source, w: source.w * scale, h: source.h * scale }, place = `${shape.w} × ${shape.h} × ${scale} ${text}`;
      const layout = stickyTextLayout(pulled);
      assert.deepEqual(layout.lines, first.lines, place);
      for (const field of ['size', 'leading', 'offset', 'padding', 'baseline', 'height']) assert.ok(Math.abs(layout[field] - first[field] * scale) < 1e-6 * scale, `${field} ${place}`);
      assert.ok(Math.abs(stickyLabelFontSize(pulled, styled(text)) - rich * scale) < 1e-6 * scale, place);
      assert.equal(stickyLabelFontSize(pulled), layout.size);
    }
  }
});

test('a narrow band fills its height or its width, and never writes smaller than a square of its short side', () => {
  const size = (w, h, text) => stickyTextLayout({ ...note, id: `bande-${w}-${h}`, w, h }, text).size;
  assert.ok(size(700, 83, 'Je peux faire ça ?') > 38, 'couchée');
  assert.ok(size(83, 420, 'Oui') > 16, 'debout');
  for (const text of sentences) for (const [w, h] of [[700, 83], [400, 83], [83, 420], [120, 360], [500, 180]]) {
    const layout = stickyTextLayout({ ...note, id: 'bande', w, h }, text), side = Math.min(w, h);
    assert.ok(layout.size >= size(side, side, text), `${w} × ${h} ${text}`);
    assert.ok(layout.lines.length * layout.leading <= layout.height + 1e-6, `${w} × ${h} ${text}`);
  }
});

test('a chosen size does not follow the note', () => {
  for (const [w, h] of [[80, 80], [160, 160], [700, 83], [900, 900]]) assert.equal(stickyTextLayout({ ...note, w, h, fontSize: 24 }, 'Oui').size, 24);
});

test('a note that becomes a shape or a paragraph keeps the size its text showed, unless the new object hides it', () => {
  const square = { ...note, w: 320, h: 320, text: 'Priorité' };
  assert.equal(convertedTextSize(square, { type: 'rect', shape: 'rectangle' }), 52);
  assert.equal(convertedTextSize(square, { type: 'text' }), 52);
  assert.equal(convertedTextSize({ ...square, fontSize: 20 }, { type: 'rect', shape: 'rectangle' }), undefined);
  const full = { ...square, text: sentences[2] };
  const kept = convertedTextSize(full, { type: 'rect', shape: 'rectangle' });
  assert.ok(kept <= stickyTextLayout(full).size && !shapeLabelOverflows({ ...full, type: 'rect', shape: 'rectangle', fontSize: kept }));
  assert.equal(convertedTextSize({ ...square, w: 16, h: 16 }, { type: 'rect', shape: 'rectangle' }), undefined);
  assert.equal(shapeLabelOverflows({ ...full, type: 'rect', shape: 'rectangle', w: 60, h: 40, fontSize: 30 }), true);
});
