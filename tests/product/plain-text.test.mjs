import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectAttachment } from '../../server/attachment-signatures.mjs';
import { plainText } from '../../server/plain-text.mjs';
import { parseTableText, tableFromCsv } from '../../src/table.ts';

const sheet = 'PRIORITÉ\u00a0;Échéance;Coût\r\nPréparer l’été…;12/01;3 €\r\n';
const rows = [['PRIORITÉ\u00a0', 'Échéance', 'Coût'], ['Préparer l’été…', '12/01', '3 €']];
/** Ce qu’écrit Excel en français avec « CSV (séparateur : point-virgule) ». */
const windows = Buffer.from(sheet.replaceAll('’', '\u0092').replaceAll('€', '\u0080').replaceAll('…', '\u0085'), 'latin1');
const utf16 = Buffer.from('\ufeff' + sheet, 'utf16le');

test('un CSV d’Excel, en Windows-1252 ou en UTF-16, se lit avec ses accents', async () => {
  for (const [name, bytes] of Object.entries({ utf8: Buffer.from(sheet), windows, utf16, reversed: Buffer.from(utf16).swap16() })) {
    assert.equal(plainText(bytes).replace('\ufeff', ''), sheet, name);
    assert.equal(inspectAttachment(bytes, 'text/csv'), 'valid', name);
    assert.deepEqual(parseTableText((await tableFromCsv(new File([bytes], 'suivi.csv'), { x: 0, y: 0 })).text), rows, name);
  }
});

test('un contenu qui n’est pas du texte reste refusé, comme de l’UTF-8 abîmé', () => {
  for (const [name, bytes] of Object.entries({ binary: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]), nul: Buffer.from('a\0é', 'latin1'),
    broken: Buffer.from([0xc3, 0xa9, 0xc3, 0x28]), hole: Buffer.from([0x41, 0x81]), half: utf16.subarray(0, 5), png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) })) {
    assert.equal(plainText(bytes), undefined, name);
    assert.equal(inspectAttachment(bytes, 'text/plain'), 'mismatch', name);
  }
  const archive = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('PK\u0003\u0004abcdef', 'latin1')]);
  assert.equal(inspectAttachment(archive, 'text/plain'), 'mismatch');
  // Un PDF annoncé comme un texte garde son type, quel que soit l’encodage du reste.
  assert.equal(inspectAttachment(Buffer.from('%PDF-1.4 été', 'latin1'), 'text/plain'), 'mismatch');
});
