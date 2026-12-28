import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDraftHistory } from '../../src/typing/draft-history.ts';
import { pasteBoardRichTextList } from '../../src/board-rich-text-list-edit.ts';

const bold = (basis, start, end) => ({ version: 1, label: { basis, runs: [{ start, end, bold: true }] } });
const at = (value, format = null, caret = value.length) => ({ value, format, selection: { start: caret, end: caret } });

test('des lettres qui se suivent font une étape, une mise en forme en fait une autre', () => {
  let time = 0;
  const steps = createDraftHistory(() => time);
  const session = {};
  steps.follow(session, at('Idee'));
  for (const text of ['Idee c', 'Idee cl', 'Idee cla']) { time += 100; steps.follow(session, at(text)); }
  steps.follow(session, at('Idee cla', bold('Idee cla', 0, 4)));
  time += 100;
  steps.follow(session, at('Idee clai', bold('Idee clai', 0, 4)));
  assert.deepEqual(steps.undo(), at('Idee cla', bold('Idee cla', 0, 4)));
  assert.deepEqual(steps.undo(), at('Idee cla'));
  assert.equal(steps.undo().value, 'Idee c');
  assert.equal(steps.undo().value, 'Idee');
  assert.equal(steps.undo(), undefined);
  assert.equal(steps.redo().value, 'Idee c');
  steps.follow(session, at('Idee co'));
  assert.equal(steps.redo(), undefined);
  // Un autre champ ne reprend rien du précédent.
  steps.follow({}, at('Autre'));
  assert.equal(steps.undo(), undefined);
});

const paste = text => pasteBoardRichTextList('', null, { start: 0, end: 0 }, text);
test('des dates collées gardent leurs numéros, une vraie liste devient une liste', () => {
  assert.equal(paste('12. mars\n13. avril'), undefined);
  assert.equal(paste('1. un\n3. trois'), undefined);
  for (const list of ['1. un\n2. deux', '1. un\n1. deux', '- a\n  1. b\n  2. c\n- d\n  1. e']) assert.equal(paste(list)?.ok, true, list);
  const mixed = paste('- le jour\n12. mars');
  assert.equal(mixed.value, 'le jour\n12. mars');
  assert.deepEqual(mixed.format.label.list.map(({ kind }) => kind), ['bullet']);
  // Sous un numéro écarté, la puce en retrait n’a pas de liste où entrer : tout se colle tel quel.
  assert.equal(paste('2. Étape\n  - détail\n3. Suite'), undefined);
  // Un retrait trop grand vaut un niveau ; quatre vrais niveaux restent refusés.
  assert.deepEqual(paste('- a\n      - b').format.label.list.map(({ depth }) => depth), [1, 2]);
  assert.deepEqual(paste('- a\n  - b\n    - c\n      - d'), { ok: false, reason: 'depth' });
});

test('au-delà de la limite, le texte d’ouverture reste la première étape', () => {
  const steps = createDraftHistory(() => 0);
  const session = {};
  steps.follow(session, at('ouverture'));
  for (let index = 0; index < 250; index += 1) steps.follow(session, at(`texte ${'ab'.repeat(index)}`));
  let last;
  for (let state = steps.undo(); state; state = steps.undo()) last = state;
  assert.equal(last.value, 'ouverture');
});
