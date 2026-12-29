import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.')) return next(`${specifier}.ts`, context); throw error; }
} });
const { mergeRichTextEdits } = await import('../../src/rich-text-merge.ts');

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
