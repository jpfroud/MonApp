import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.')) return next(`${specifier}.ts`, context); throw error; }
} });
const { followTextStep, mergeRichTextEdits } = await import('../../src/rich-text-merge.ts');

const rich = (text, runs, more) => ({ text, format: { version: 1, label: { basis: text, ...(runs?.length && { runs }), ...more } } });
const plain = text => ({ text, format: null });
const words = (text, word, style) => ({ start: text.indexOf(word), end: text.indexOf(word) + word.length, ...style });
const styled = (text, ...parts) => rich(text, parts.map(([word, style]) => words(text, word, style)));

const cases = [
  ['chacun ajoute, le gras de l’un reste', styled('un deux', ['un', { bold: true }]), styled('un deux trois', ['un', { bold: true }]), styled('zéro un deux', ['un', { bold: true }]),
    styled('zéro un deux trois', ['un', { bold: true }])],
  ['un style chacun, sur deux mots', plain('un deux'), styled('un deux', ['un', { bold: true }]), styled('un deux', ['deux', { italic: true }]),
    styled('un deux', ['un', { bold: true }], ['deux', { italic: true }])],
  ['deux styles sur le même mot', plain('un deux'), styled('un deux', ['un', { bold: true }]), styled('un deux', ['un', { color: '#ff0000' }]),
    styled('un deux', ['un', { bold: true, color: '#ff0000' }])],
  ['un gras retiré ici ne revient pas', styled('un deux', ['un', { bold: true }]), plain('un deux trois'), styled('le un deux', ['un', { bold: true }]), plain('le un deux trois')],
  ['un gras retiré par l’autre ne revient pas', styled('un deux', ['un', { bold: true }]), styled('un deux trois', ['un', { bold: true }]), plain('un deux'), plain('un deux trois')],
  ['texte simple contre texte mis en forme par l’autre', plain('un'), plain('un deux'), styled('zéro un', ['zéro', { bold: true }]), styled('zéro un deux', ['zéro', { bold: true }])],
  ['deux listes : la ligne de chacun', rich('un', [], { list: [{ start: 0, kind: 'bullet', depth: 1 }] }),
    rich('un\ndeux', [], { list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 3, kind: 'bullet', depth: 1 }] }),
    rich('zéro\nun', [], { list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 5, kind: 'bullet', depth: 1 }] }),
    rich('zéro\nun\ndeux', [], { list: [0, 5, 8].map(start => ({ start, kind: 'bullet', depth: 1 })) })],
  ['police de l’un, soulignement de l’autre', plain('un'), rich('un', [], { defaults: { family: 'serif' } }), rich('un', [], { defaults: { underline: true } }),
    rich('un', [], { defaults: { family: 'serif', underline: true } })],
];
for (const [name, base, mine, theirs, expected] of cases) {
  test(`réunit : ${name}`, () => assert.deepEqual(mergeRichTextEdits(base, mine, theirs), expected));
}

test('mots identiques, mis en forme par l’autre : son style reste, sans conflit', () => {
  const bold = styled('un deux', ['un', { bold: true }]);
  assert.deepEqual(mergeRichTextEdits(plain('un'), plain('un deux'), bold), bold);
  assert.deepEqual(mergeRichTextEdits(plain('un deux'), plain('un deux'), bold), bold);
  assert.equal(mergeRichTextEdits(plain('un deux'), styled('un deux', ['un', { bold: false }]), styled('trois', ['trois', { bold: true }])), null);
});
test('le même enregistrement, déjà fait ailleurs, n’est pas un conflit', () => {
  const same = styled('un deux', ['un', { bold: true }]);
  assert.deepEqual(mergeRichTextEdits(plain('un'), same, same), same);
});
test('laisse la personne choisir : même mot récrit par les deux', () => {
  assert.equal(mergeRichTextEdits(styled('le chat', ['le', { bold: true }]), styled('le chien', ['le', { bold: true }]), styled('le cheval', ['le', { bold: true }])), null);
});
test('laisse la personne choisir : le mot mis en forme n’existe plus', () => {
  assert.equal(mergeRichTextEdits(plain('un deux'), styled('un deux', ['deux', { underline: true }]), plain('sept')), null);
});
test('laisse la personne choisir : l’autre a récrit la phrase dont un mot vient d’être souligné', () => {
  assert.equal(mergeRichTextEdits(plain('Lancement de l’atelier'), styled('Lancement de l’atelier', ['atelier', { underline: true }]), plain('Lancement confirmé')), null);
  assert.equal(mergeRichTextEdits(plain('un atelier ouvert'), styled('un atelier ouvert', ['atelier', { underline: true }]), plain('un entretien fermé')), null);
});
test('laisse la personne choisir : l’autre vient de mettre un lien sur le mot récrit ici', () => {
  assert.equal(mergeRichTextEdits(plain('voir le plan'), plain('voir le budget'), styled('voir le plan', ['plan', { link: 'https://example.test/' }])), null);
});

const link = { link: 'https://example.test/' }, item = start => ({ start, kind: 'bullet', depth: 1 });
/** Un ajout d’un seul tenant à la fin de `base`, avec son style. */
const adds = (base, more, style) => style ? rich(base + more, [{ start: base.length, end: base.length + more.length, ...style }]) : plain(base + more);
const apart = [
  ['mon gras ne prend pas ses mots', 'Idées du jour', [' de juin', { bold: true }], [' à Lyon'], { text: 'Idées du jour à Lyon de juin', runs: [[20, 28]] }],
  ['son gras ne prend pas mes mots', 'Idées du jour', [' de juin'], [' à Lyon', { bold: true }], { text: 'Idées du jour à Lyon de juin', runs: [[13, 20]] }],
  ['mon lien reste sur mon mot, première lettre commune', 'Voir', [' Zoé', link], [' Zacharie'], { text: 'Voir Zacharie Zoé', runs: [[13, 17]] }],
  ['mon lien ne passe pas au mot qui commence pareil', 'Voir', [' plan', link], [' planning'], { text: 'Voir planning plan', runs: [[13, 18]] }],
];
for (const [name, base, mine, theirs, { text, runs }] of apart) test(`deux ajouts à la même place : ${name}`, () => {
  const merged = mergeRichTextEdits(plain(base), adds(base, ...mine), adds(base, ...theirs));
  assert.equal(merged.text, text);
  assert.deepEqual(merged.format.label.runs.map(({ start, end }) => [start, end]), runs);
});
test('deux ajouts à la même place, chacun sa couleur', () => {
  const merged = mergeRichTextEdits(plain('un'), adds('un', ' bleu', { color: '#0000ff' }), adds('un', ' rouge', { color: '#ff0000' }));
  assert.deepEqual(merged, rich('un rouge bleu', [{ start: 2, end: 8, color: '#ff0000' }, { start: 8, end: 13, color: '#0000ff' }]));
});
test('un ajout dans un passage que l’autre vient de mettre en forme en prend le style ; un mot complété aussi', () => {
  assert.deepEqual(mergeRichTextEdits(plain('un deux'), plain('un et deux'), rich('un deux', [{ start: 0, end: 7, bold: true }])), rich('un et deux', [{ start: 0, end: 10, bold: true }]));
  assert.deepEqual(mergeRichTextEdits(plain('le plan'), plain('le plans'), styled('le plan', ['plan', { bold: true }])), styled('le plans', ['plans', { bold: true }]));
});
test('un ajout qui continue un passage gras reste gras, et suit celui qui retire ce gras', () => {
  const bold = text => rich(text, [{ start: 0, end: text.length, bold: true }]);
  assert.deepEqual(mergeRichTextEdits(bold('un'), bold('un deux'), bold('zéro un')), bold('zéro un deux'));
  assert.deepEqual(mergeRichTextEdits(bold('un'), bold('un deux'), plain('un')), plain('un deux'));
});
test('listes : chacun ajoute sa ligne à la fin, et la puce reste sur sa ligne quand l’autre en insère une avant', () => {
  assert.deepEqual(mergeRichTextEdits(rich('un', [], { list: [item(0)] }), rich('un\ndeux', [], { list: [item(0), item(3)] }), rich('un\ntrois', [], { list: [item(0), item(3)] })),
    rich('un\ntrois\ndeux', [], { list: [item(0), item(3), item(9)] }));
  assert.deepEqual(mergeRichTextEdits(plain('un\ndeux'), rich('un\ndeux', [], { list: [item(3)] }), plain('un\nx\ndeux')), rich('un\nx\ndeux', [], { list: [item(5)] }));
});
test('le style de chacun reste sur ses mots, au hasard des ajouts', () => {
  let seed = 7;
  const random = limit => (seed = (seed * 1103515245 + 12345) % 2147483648) % limit;
  let merged = 0;
  for (let round = 0; round < 3000; round++) {
    const base = Array.from({ length: 1 + random(5) }, (_, index) => `b${index}`);
    const write = (mark, style) => {
      const words = [...base], at = random(words.length + 1);
      words.splice(at, 0, ...Array.from({ length: 1 + random(2) }, (_, index) => mark + index));
      const text = words.join(' '), start = words.slice(0, at).join(' ').length, end = text.length - words.slice(words.findLastIndex(word => word[0] === mark) + 1).join(' ').length;
      return rich(text, [{ start, end, ...style }]);
    };
    const [mine, theirs] = [write('m', { bold: true }), write('t', { italic: true })];
    const result = mergeRichTextEdits(plain(base.join(' ')), mine, theirs);
    if (!result) continue;
    merged++;
    for (const { index, 0: word } of result.text.matchAll(/\S+/gu)) {
      const marks = result.format.label.runs.filter(({ start, end }) => start < index + word.length && end > index).map(({ bold, italic }) => [bold, italic]);
      assert.deepEqual(marks, word[0] === 'm' ? [[true, undefined]] : word[0] === 't' ? [[undefined, true]] : [], `${word} dans « ${result.text} »`);
    }
  }
  assert.ok(merged > 2900, String(merged));
});
test('cellule réunie : le gras de l’un ne prend pas les mots de l’autre, celui du départ continue', () => {
  const step = { text: 'relire vite le plan', joined: { before: 'relire', mine: 'relire le plan' } };
  assert.deepEqual(followTextStep('relire vite', styled('relire vite', ['vite', { bold: true }]).format, step), styled(step.text, ['vite', { bold: true }]).format);
  assert.deepEqual(followTextStep('relire vite', rich('relire vite', [{ start: 0, end: 11, bold: true }]).format, step).label.runs, [{ start: 0, end: 19, bold: true }]);
});
