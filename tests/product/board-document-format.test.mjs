import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankBoardDocument, boardDocumentLimits, boardDocumentMarkdown, boardDocumentText, decodeBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';

const prefix = 'monapp-document/1\n';
const paragraph = (id, text = '') => ({ id, kind: 'paragraph', text });

test('document encoding orders keys, normalizes line endings and retains literal content and IDs', () => {
  const input = Object.freeze({ blocks: Object.freeze([
    Object.freeze({ text: '  À lire\r\n\t<élément> & texte\r ', kind: 'paragraph', id: 'ligne_1' }),
    Object.freeze({ kind: 'heading', id: 'partie-1', text: ' Décision' }),
    Object.freeze({ checked: false, text: ' Relire  ', id: 'action_1', kind: 'checklist' }),
  ]), title: ' Préparation\r\néquipe ' });
  const canonical = { title: ' Préparation\néquipe ', blocks: [
    paragraph('ligne_1', '  À lire\n\t<élément> & texte\n '),
    { id: 'partie-1', kind: 'heading', text: ' Décision' },
    { id: 'action_1', kind: 'checklist', text: ' Relire  ', checked: false },
  ] };
  const encoded = encodeBoardDocument(input);
  assert.equal(encoded, `${prefix}${JSON.stringify(canonical)}`);
  assert.deepEqual(decodeBoardDocument(encoded), canonical);
  assert.equal(boardDocumentText(canonical), ' Préparation\néquipe \n  À lire\n\t<élément> & texte\n \n Décision\n Relire  ');
  assert.equal(encodeBoardDocument(blankBoardDocument()), `${prefix}{"title":"","blocks":[]}`);
  assert.equal(boardDocumentText(blankBoardDocument()), '');
  assert.equal(boardDocumentMarkdown(blankBoardDocument()), '');
  assert.notEqual(blankBoardDocument().blocks, blankBoardDocument().blocks);
});

test('the decoder refuses alternate and malformed serialized documents, including duplicate identifiers', () => {
  const valid = { title: 'Acté', blocks: [paragraph('partie')] };
  const canonical = encodeBoardDocument(valid);
  for (const value of [
    null, 42, {}, 'Acté', `monapp-document/2\n${JSON.stringify(valid)}`, `${canonical}\n`,
    `${prefix} ${JSON.stringify(valid)}`, `${prefix}${JSON.stringify({ blocks: valid.blocks, title: valid.title })}`,
    `${prefix}${JSON.stringify({ title: valid.title, blocks: [{ text: '', kind: 'paragraph', id: 'partie' }] })}`,
    `${prefix}${JSON.stringify({ title: 'Retour\r\n', blocks: [] })}`,
    `${prefix}{"title":"Acté","title":"Acté","blocks":[]}`,
    `${prefix}${JSON.stringify({ ...valid, blocks: [paragraph('dup'), paragraph('dup')] })}`,
    `${prefix}${JSON.stringify({ ...valid, version: 1 })}`,
  ]) assert.equal(decodeBoardDocument(value), null);

  for (const invalidBlock of [
    paragraph(''), paragraph('  espace'), paragraph('id\n'), paragraph('Équipe'), paragraph('x'.repeat(65)),
    { ...paragraph('checked'), checked: true },
    { id: 'bad-type', kind: 'code', text: 'Inconnu' },
    { id: 'missing-checked', kind: 'checklist', text: '' },
    { id: 'checked-string', kind: 'checklist', text: '', checked: 'true' },
    { id: 'nontext', kind: 'paragraph', text: false },
  ]) assert.throws(() => encodeBoardDocument({ title: '', blocks: [invalidBlock] }), TypeError);
  assert.throws(() => encodeBoardDocument({ ...valid, blocks: [paragraph('dup'), paragraph('dup')] }), /même identifiant/u);
});

test('paragraph, title, block count and canonical wire bounds use UTF-16 code units', () => {
  const { title, block, blocks, encoded } = boardDocumentLimits;
  assert.deepEqual(boardDocumentLimits, { title: 160, block: 2000, blocks: 64, encoded: 8192 });
  const valid = { title: '🤝'.repeat(title / 2), blocks: [paragraph('texte', 'à'.repeat(block))] };
  assert.deepEqual(decodeBoardDocument(encodeBoardDocument(valid)), valid);
  assert.throws(() => encodeBoardDocument({ ...valid, title: `${valid.title}a` }), /titre du document/u);
  assert.throws(() => encodeBoardDocument({ title: '', blocks: [paragraph('texte', 'a'.repeat(block + 1))] }), /texte d’un bloc/u);

  const many = { title: '', blocks: Array.from({ length: blocks }, (_, index) => paragraph(`partie-${index}`)) };
  assert.equal(decodeBoardDocument(encodeBoardDocument(many)).blocks.length, blocks);
  assert.throws(() => encodeBoardDocument({ ...many, blocks: [...many.blocks, paragraph('dernier')] }), /64 blocs/u);

  const full = { title: '', blocks: [...Array.from({ length: 4 }, (_, index) => paragraph(`texte-${index}`, 'à'.repeat(1900))), paragraph('reste')] };
  full.blocks.at(-1).text = 'à'.repeat(encoded - encodeBoardDocument(full).length);
  const maximum = encodeBoardDocument(full);
  assert.equal(maximum.length, encoded);
  assert.deepEqual(decodeBoardDocument(maximum), full);
  full.blocks.at(-1).text += 'à';
  assert.throws(() => encodeBoardDocument(full), /contenu total/u);
  assert.equal(decodeBoardDocument(`${prefix}${JSON.stringify(full)}`), null);
});

test('the complete Markdown export keeps authored markup and link punctuation literal', () => {
  const document = { title: 'Atelier [recette]', blocks: [
    { id: 'decision1', kind: 'heading', text: '## Suivi' },
    paragraph('detail1', '    <b>x</b> & texte\r\n[ouvrir](https://exemple.test/)'),
    { id: 'liste1', kind: 'bullet', text: 'Préparer (local)\nseconde ligne' },
    { id: 'action1', kind: 'checklist', text: 'Cocher {oui}', checked: true },
    { id: 'action2', kind: 'checklist', text: 'Rédiger enfin', checked: false },
  ] };
  const markdown = boardDocumentMarkdown(document);
  assert.equal(markdown, [
    String.raw`# Atelier \[recette\]`,
    '',
    String.raw`## \#\# Suivi`,
    '',
    String.raw`&#32;&#32;&#32;&#32;\<b\>x\<\/b\> \& texte` + '  ',
    String.raw`\[ouvrir\]\(https\:\/\/exemple\.test\/\)`,
    '',
    String.raw`- Préparer \(local\)` + '  ',
    '  seconde ligne',
    String.raw`- [x] Cocher \{oui\}`,
    '- [ ] Rédiger enfin',
    '',
  ].join('\n'));
  assert.doesNotMatch(markdown, /monapp-document\/1|decision1|<b>|https:\/\//u);
  assert.equal(boardDocumentText(document), 'Atelier [recette]\n## Suivi\n    <b>x</b> & texte\n[ouvrir](https://exemple.test/)\nPréparer (local)\nseconde ligne\nCocher {oui}\nRédiger enfin');
});
