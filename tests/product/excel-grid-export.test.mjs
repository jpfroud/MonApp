import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { gridToXlsx } from '../../src/excel-grid-export.ts';

function parts(rows, kinds) {
  const fields = kinds?.map(kind => ({ kind })) ?? null;
  const archive = unzipSync(gridToXlsx(rows, fields));
  return Object.fromEntries(Object.entries(archive).map(([name, bytes]) => [name, strFromU8(bytes)]));
}

const worksheet = 'xl/worksheets/sheet1.xml';

test('a grid exports one static OOXML sheet with literal text, explicit blanks and safe text escaping', () => {
  const rows = [
    ['', '1,25', '2029-01-01', '', '', '', ''],
    ['=1+2', '', '', '+0012', '-007', '@client', '  <f>Libre & sûr 🚀</f>  '],
    ['\tLigne 1\r\nLigne 2', '_x000D_x000A_', '\u0000\u000b', '', '', '', ''],
    ['', '', '', '', '', '', ''],
  ];
  const entries = parts(rows, ['text', 'decimal', 'date', 'text', 'text', 'text', 'text']);
  assert.deepEqual(Object.keys(entries).sort(), [
    '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', worksheet,
  ].sort());
  assert.match(entries['xl/workbook.xml'], /<sheet name="Grille" sheetId="1" r:id="rId1"\/>/u);
  const sheet = entries[worksheet];
  assert.match(sheet, /<dimension ref="A1:G4"\/>/u);
  assert.match(sheet, /<c r="B1" t="inlineStr"><is><t xml:space="preserve">1,25<\/t>/u);
  assert.match(sheet, /<c r="C1" t="inlineStr"><is><t xml:space="preserve">2029-01-01<\/t>/u);
  for (const literal of ['=1+2', '+0012', '-007', '@client', '  &lt;f&gt;Libre &amp; sûr 🚀&lt;/f&gt;  ',
    '\tLigne 1_x000d_\nLigne 2', '_x005F_x000D_x005F_x000A_', '_x0000__x000b_']) {
    assert.ok(sheet.includes('<t xml:space="preserve">' + literal + '</t>'), literal);
  }
  assert.match(sheet, /<c r="G4" t="inlineStr"><is><t xml:space="preserve"><\/t>/u);
  assert.doesNotMatch(Object.values(entries).join('\n'), /<f(?:\s|>)|<hyperlink|TargetMode=|<externalLink|macroEnabled/iu);
  assert.deepEqual(gridToXlsx(rows, null), gridToXlsx(rows, null));
});

test('the exporter defaults unsafe decimals and old dates to literal cells while assigning genuine Excel values to safe ones', () => {
  const tooSmall = '0.' + '0'.repeat(320) + '1';
  const tooLarge = '1' + '0'.repeat(310);
  const entries = parts([
    ['Montant', 'Date', 'Calcul'],
    [' -0,125 ', '1900-02-28', '-0.25'],
    ['12345678901234567', '1900-03-01', ''],
    ['999999999999999', '1899-12-31', ''],
    ['1.234567890123456', '9999-12-31', ''],
    [tooSmall, '1900-02-29', ''],
    [tooLarge, ' 2000-02-29 ', '42'],
  ], ['decimal', 'date', 'decimal']);
  const sheet = entries[worksheet];
  assert.match(sheet, /<c r="A2"><v>-0\.125<\/v><\/c>/u);
  assert.match(sheet, /<c r="A4"><v>999999999999999<\/v><\/c>/u);
  assert.match(sheet, /<c r="C2"><v>-0\.25<\/v><\/c>/u);
  assert.match(sheet, /<c r="C7"><v>42<\/v><\/c>/u);
  assert.match(sheet, /<c r="B2" s="1"><v>59<\/v><\/c>/u);
  assert.match(sheet, /<c r="B3" s="1"><v>61<\/v><\/c>/u);
  assert.match(sheet, /<c r="B5" s="1"><v>2958465<\/v><\/c>/u);
  assert.match(sheet, /<c r="B7" s="1"><v>36585<\/v><\/c>/u);
  assert.match(entries['xl/styles.xml'], /<numFmt numFmtId="164" formatCode="yyyy-mm-dd"\/>/u);
  for (const [address, value] of [['A3', '12345678901234567'], ['A5', '1.234567890123456'], ['B4', '1899-12-31'],
    ['A6', tooSmall], ['A7', tooLarge], ['B6', '1900-02-29']]) {
    assert.ok(sheet.includes('<c r="' + address + '" t="inlineStr"><is><t xml:space="preserve">' + value + '</t>'));
  }
  assert.throws(() => gridToXlsx([['Texte'], ['\ud800']], null), /texte.*illisible/u);
  assert.throws(() => gridToXlsx([['A', 'B'], ['une cellule']], null), /structure/u);
  assert.throws(() => gridToXlsx([Array(11).fill('')], null), /structure/u);
});
