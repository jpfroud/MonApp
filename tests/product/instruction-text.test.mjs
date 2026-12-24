import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instructionBlocks, instructionContent, sameInstruction } from '../../src/presentation/instruction-text.ts';

const lines = content => instructionBlocks(content).flatMap(({ kind, start, lines: rows }) => rows.map((pieces, index) => ({
  prefix: kind === 'bullets' ? '• ' : kind === 'numbers' ? `${start + index}. ` : '', pieces })));

test('une consigne se lit en paragraphes et en listes, puis se réécrit à l’identique', () => {
  const text = 'Avant\n\n• un\n• deux\n1. voir\n2. voter\n4. finir\nAprès';
  const content = { text, marks: [[0, 5, 1], [9, 11, 2], [27, 36, 5]] };
  assert.deepEqual(instructionBlocks(content).map(({ kind, start, lines: { length } }) => [kind, start, length]),
    [['text', 1, 2], ['bullets', 1, 2], ['numbers', 1, 2], ['numbers', 4, 1], ['text', 1, 1]]);
  assert.equal(instructionContent(lines(content)).text, text);
  assert.ok(sameInstruction(instructionContent(lines({ text, marks: [[0, 5, 1], [9, 11, 2]] })), { text, marks: [[0, 5, 1], [9, 11, 2]] }));
  // Un texte ordinaire reste un texte : une heure, un nombre collé ou un tiret ne font pas une liste.
  assert.deepEqual(instructionBlocks({ text: '10h30\n3.5 points\n- tiret\n0. zéro', marks: [] }).map(({ kind }) => kind), ['text']);
});

test('les blancs retirés autour du texte ne décalent pas la mise en forme', () => {
  assert.deepEqual(instructionContent([{ prefix: '', pieces: [] }, { prefix: '', pieces: [{ text: '  ', style: 1 }, { text: 'Lire', style: 1 }, { text: ' ici ', style: 0 }, { text: ' ', style: 4 }] }]),
    { text: 'Lire ici', marks: [[0, 4, 1]] });
  assert.deepEqual(instructionContent([{ prefix: '', pieces: [{ text: ' ', style: 1 }] }]), { text: '', marks: [] });
});
