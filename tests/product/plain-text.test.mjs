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

/** Octets écrits par un Windows de ce pays. Node ne sait que les lire : la table se retrouve en lisant chaque suite possible. */
function encoded(text, encoding) {
  const decoder = new TextDecoder(encoding), table = new Map();
  for (let high = 0x80; high < 0x100; high += 1) {
    table.set(decoder.decode(Uint8Array.of(high)), [high]);
    for (let low = 0x30; low < 0x100; low += 1) {
      const sign = decoder.decode(Uint8Array.of(high, low));
      if ([...sign].length === 1 && !table.has(sign)) table.set(sign, [high, low]);
    }
  }
  return Buffer.from([...text].flatMap(sign => sign < '\u0080' ? sign.charCodeAt(0) : table.get(sign) ?? assert.fail(`${sign} : ${encoding}`)));
}

test('a CSV written by Excel in another country is read in the language of the person, and never at the cost of a French one', () => {
  for (const [language, encoding, text] of [['ja-JP', 'shift_jis', '会議,担当者,2026年1月\r\n企画,田中さん,はい'], ['zh-CN', 'gb18030', '项目,负责人\r\n设计评审,王芳'], ['zh-Hant-TW', 'big5', '專案,負責人\r\n設計審查,王芳'],
    ['ko', 'euc-kr', '회의,담당자\r\n기획,김민수'], ['ru-RU', 'windows-1251', 'Задача,Срок\r\nОтчёт,Завтра'], ['el', 'windows-1253', 'Εργασία,Ημερομηνία'], ['he', 'windows-1255', 'משימה,תאריך'],
    ['ar', 'windows-1256', 'المهمة,التاريخ'], ['th', 'windows-874', 'งาน,วันที่'], ['pl-PL', 'windows-1250', 'Zażółć gęślą jaźń'], ['tr', 'windows-1254', 'Görev,Şubat,Ağaç']]) {
    const bytes = encoded(text, encoding);
    assert.equal(plainText(bytes, [language, 'en-US']), text, language);
    if (!['pl-PL', 'tr'].includes(language)) assert.equal(inspectAttachment(bytes, 'text/csv'), 'valid', language);
  }
  for (const language of ['ja', 'zh-CN', 'zh-TW', 'ko', 'ru', 'el', 'he', 'ar', 'th', 'de']) assert.equal(plainText(windows, [language]), sheet, language);
  for (const other of ['pl', 'cs', 'vi', 'ru']) assert.equal(plainText(windows, ['fr-FR', 'en', other]), sheet, other);
  assert.equal(plainText(Buffer.from('Créée;Idée', 'latin1'), ['ru']), 'Créée;Idée');
  const filler = Buffer.alloc(8 * 1024 * 1024, 0xe9), start = performance.now();
  inspectAttachment(filler, 'text/plain');
  assert.ok(performance.now() - start < 3000);
});
