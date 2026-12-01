import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankBoardDocument, boardDocumentLimits, decodeBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { mergeBoardDocumentEdits } from '../../src/document-edit-merge.ts';

const paragraph = (id, text) => ({ id, kind: 'paragraph', text });
const baseDocument = () => ({
  title: 'Revue d’équipe',
  blocks: [paragraph('intro', 'Une introduction'), paragraph('corps', 'Une décision'),
    { id: 'suivi', kind: 'checklist', text: 'Préparer le compte rendu', checked: false }],
});
const changeText = (document, index, text) => ({ ...document,
  blocks: document.blocks.map((block, position) => position === index ? { ...block, text } : block) });
const merge = (base, local, confirmed) => mergeBoardDocumentEdits(
  encodeBoardDocument(base), encodeBoardDocument(local), encodeBoardDocument(confirmed));

test('independent block and title changes preserve the confirmed document structure and literal text', () => {
  const base = baseDocument();
  const literal = '  Nouvelle revue\n\tÉquipe <Ouest> & Est 🧭  ';
  const local = changeText(base, 0, literal);
  const confirmed = { ...changeText(base, 1, 'Une autre décision'), title: 'Revue confirmée' };
  const result = merge(base, local, confirmed);
  assert.deepEqual(result, { document: changeText(confirmed, 0, literal), focus: 'text-intro' });
  assert.deepEqual(decodeBoardDocument(encodeBoardDocument(result.document)), result.document);
  assert.equal(base.blocks[0].text, 'Une introduction');
  assert.equal(confirmed.blocks[0].text, 'Une introduction');

  const localTitle = { ...changeText(base, 0, literal), title: 'Titre local' };
  const remoteBlock = changeText(base, 1, 'Détail confirmé');
  assert.deepEqual(merge(base, localTitle, remoteBlock), {
    document: { ...changeText(remoteBlock, 0, literal), title: localTitle.title }, focus: 'title',
  });
});

test('converged edits preserve the remote value and only remaining local changes receive focus', () => {
  const base = baseDocument();
  const agreed = { ...changeText(base, 0, 'Introduction commune'), title: 'Titre commun' };
  const confirmed = changeText(agreed, 1, 'Décision confirmée');
  assert.deepEqual(merge(base, agreed, confirmed), { document: confirmed, focus: null });
  assert.deepEqual(merge(base, base, base), { document: base, focus: null });
  const blank = blankBoardDocument();
  assert.deepEqual(merge(blank, blank, blank), { document: blank, focus: null });
  const local = changeText(agreed, 2, '');
  assert.deepEqual(merge(base, local, confirmed), { document: changeText(confirmed, 2, ''), focus: 'text-suivi' });
});

test('different edits to the same title or block cannot merge', () => {
  const base = baseDocument();
  assert.equal(merge(base, { ...base, title: 'Local' }, { ...base, title: 'Confirmé' }), null);
  assert.equal(merge(base, changeText(base, 0, ''), changeText(base, 0, 'Autre texte')), null);
});

test('additions, deletions, replacement, reordering, kinds and checklist state reject on either side', () => {
  const base = baseDocument();
  const local = changeText(base, 1, 'Édition indépendante');
  const [first, middle, last] = base.blocks;
  for (const blocks of [
    [...base.blocks, paragraph('ajout', '')], [first, last], [{ ...first, id: 'nouveau' }, middle, last],
    [middle, first, last], [{ ...first, kind: 'heading' }, middle, last],
    [first, middle, { ...last, checked: true }],
  ]) {
    const changed = { ...base, blocks };
    assert.equal(merge(base, local, changed), null);
    assert.equal(merge(base, changed, local), null);
    assert.equal(merge(base, changed, changed), null);
  }
});

test('the merge requires canonical v1 input on all sides', () => {
  const valid = encodeBoardDocument(baseDocument());
  for (const invalid of ['', valid + '\n', valid.replace('monapp-document/1', 'monapp-document/2')]) {
    assert.equal(mergeBoardDocumentEdits(invalid, valid, valid), null);
    assert.equal(mergeBoardDocumentEdits(valid, invalid, valid), null);
    assert.equal(mergeBoardDocumentEdits(valid, valid, invalid), null);
  }
});

test('combined independent edits obey the existing encoded UTF-16 budget', () => {
  const base = { title: '', blocks: [
    ...Array.from({ length: 4 }, (_, index) => paragraph('long-' + index, 'é'.repeat(1900))),
    paragraph('local', ''), paragraph('confirme', ''),
  ] };
  const room = boardDocumentLimits.encoded - encodeBoardDocument(base).length;
  const local = changeText(base, 4, '🧭');
  const fits = changeText(base, 5, 'a'.repeat(room - 2));
  const full = merge(base, local, fits);
  assert.equal(encodeBoardDocument(full.document).length, boardDocumentLimits.encoded);
  assert.equal(full.focus, 'text-local');
  const overflow = changeText(base, 5, 'a'.repeat(room - 1));
  assert.doesNotThrow(() => encodeBoardDocument(overflow));
  assert.equal(merge(base, local, overflow), null);
});
