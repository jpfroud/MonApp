import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maximumSummaryNotes, summarizeNotes } from '../../src/note-summary.ts';

test('a summary selects exact excerpts, de-duplicates quotes across notes and displays shared lexicon', () => {
  const sources = [
    { id: 'a', text: 'Préparer le dossier. Appeler Camille.\nPréparer le dossier.' },
    { id: 'b', text: 'Préparer le dossier. Dossier à remettre mardi.' },
    { id: 'c', text: 'Valider le budget\n\n' },
    { id: 'd', text: '  \r\n' },
  ];
  const summary = summarizeNotes(sources);
  assert.deepEqual(summary.keywords, ['dossier', 'préparer']);
  assert.deepEqual(summary.excerpts[0], { text: 'Préparer le dossier.', sourceIds: ['a', 'b'] });
  assert.equal(summary.excerpts.filter(excerpt => excerpt.text === 'Préparer le dossier.').length, 1);
  assert.deepEqual(summary.excerpts[1], { text: 'Valider le budget', sourceIds: ['c'] });
  for (const { text, sourceIds } of summary.excerpts) {
    for (const id of sourceIds) assert.ok(sources.find(source => source.id === id).text.includes(text));
  }
  assert.deepEqual(summarizeNotes([{ id: 'blank' }]), { keywords: [], excerpts: [] });
});

test('excerpts preserve Unicode code points and have bounded count and size', () => {
  const emoji = '📌';
  const [{ text }] = summarizeNotes([{ id: 'emoji', text: emoji.repeat(300) }]).excerpts;
  assert.equal(text, emoji.repeat(219) + '…');
  const notes = Array.from({ length: maximumSummaryNotes }, (_, index) => ({ id: String(index), text: 'Note ' + index }));
  const summary = summarizeNotes(notes);
  assert.equal(summary.excerpts.length, 8);
  assert.equal(new Set(summary.excerpts.flatMap(excerpt => excerpt.sourceIds)).size, 8);
  assert.throws(() => summarizeNotes([...notes, { id: 'extra', text: 'Limite' }]), RangeError);
});
