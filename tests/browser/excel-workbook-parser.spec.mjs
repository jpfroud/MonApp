import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { syntheticXlsx } from './fixtures/xlsx.mjs';

const entry = fileURLToPath(new URL('../../src/excel-workbook.ts', import.meta.url));
const tiny = '<row r="1"><c r="A1"><v>1</v></c></row>';
const ordinary = rows => syntheticXlsx({ sheets: [{ name: 'Mesures', rows }] });

let bundle;
test.beforeAll(async () => {
  const result = await build({ configFile: false, logLevel: 'silent', build: {
    lib: { entry, name: 'TestCanevifExcel', formats: ['iife'] }, write: false, minify: false,
  } });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(item => item.output);
  bundle = outputs.find(item => item.type === 'chunk').code;
});

test.beforeEach(async ({ page }) => {
  const url = 'http://127.0.0.1:4197/excel-parser-test';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' }));
  await page.goto(url);
  await page.addScriptTag({ content: bundle });
});

test('Excel sélectionne une feuille visible et produit une grille native à partir des valeurs incluses', async ({ page }) => {
  const source = syntheticXlsx({
    sheets: [
      { id: 8, name: 'Équipe A', rows: '<row r="3"><c r="B3" t="s"><v>0</v></c>'
        + '<c r="C3" t="inlineStr"><is><r><t>Montant</t></r><r><t xml:space="preserve"> net _x</t></r><r><t>0041_</t></r></is></c></row>'
        + '<row r="4"><c r="B4" t="inlineStr"><is><t>Équipe_x000A_A</t><rPh><t>ignoré</t></rPh></is></c>'
        + '<c r="C4"><v>12.50</v></c><c r="E4" t="b"><v>1</v></c><c r="F4" t="e"><v>#N/A</v></c>'
        + '<c r="G4"><f>[1]Source!A1</f><v>42</v></c><c r="H4"><f>1+2</f></c>'
        + '<c r="I4" t="str"><f>CONCAT(A1,B1)</f><v>_x005F_x000D_</v></c></row>'
        + '<row r="6"><c r="B6" s="1"><v>61</v></c><c r="C6" t="d"><v>2024-02-29</v></c>'
        + '<c r="D6" s="2"><v>61.5</v></c><c r="XFD6" s="1"/></row>' },
      { id: 2, name: 'Résumé', rows: tiny }, { name: 'Privée', state: 'veryHidden', rows: tiny },
      { name: 'Graphique', kind: 'chartsheet' },
    ],
    shared: '<si><t xml:space="preserve"> Libellé &amp; texte </t></si>',
    styles: '<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/></cellXfs>',
    overrides: { 'xl/externalLinks/_rels/externalLink1.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rIdExternal" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath"'
      + ' Target="https://inaccessible.example.test/Classeur.xlsx" TargetMode="External"/></Relationships>' },
  });
  const requests = [];
  await page.route('https://inaccessible.example.test/**', route => { requests.push(route.request().url()); return route.abort(); });
  const imported = await page.evaluate(async bytes => {
    const parser = window.TestCanevifExcel;
    const workbook = await parser.openExcelWorkbook(Uint8Array.from(bytes), new AbortController().signal);
    const worksheet = workbook.readSheet('8');
    return { sheets: workbook.sheets, worksheet, object: parser.excelWorksheetToTable(worksheet, { x: 400, y: 300 }),
      other: workbook.readSheet('2') };
  }, Array.from(source));
  expect(imported.sheets).toEqual([{ id: '8', name: 'Équipe A' }, { id: '2', name: 'Résumé' }]);
  expect(imported.worksheet).toMatchObject({ name: 'Équipe A', uncachedFormulas: 1, rows: [
    [' Libellé & texte ', 'Montant net _x0041_', '', '', '', '', '', ''],
    ['Équipe\nA', '12.50', '', 'TRUE', '#N/A', '42', '', '_x000D_'],
    ['', '', '', '', '', '', '', ''],
    ['1900-03-01', '2024-02-29', '1900-03-01T12:00:00', '', '', '', '', ''],
  ] });
  expect(imported.other).toMatchObject({ name: 'Résumé', rows: [['1']], uncachedFormulas: 0 });
  expect(imported.object.type).toBe('table');
  expect(imported.object.x + imported.object.w / 2).toBe(400);
  expect(imported.object.y + imported.object.h / 2).toBe(300);
  expect(imported.object.text).toBe(imported.worksheet.text);
  expect(requests).toEqual([]);
});

test('Excel Strict, système 1904 et formats nommés usuels', async ({ page }) => {
  const source = syntheticXlsx({ strict: true, date1904: true, sheets: [{ name: 'Dates', rows:
    '<row><c r="K7" s="1"><v>0</v></c><c s="2"><v>1.5</v></c><c s="3"><v>1.5</v></c>'
      + '<c t="b"><v>0</v></c><c t="d"><v>2026-11-30T08:30:01Z</v></c></row>' }],
    styles: '<numFmts count="1"><numFmt numFmtId="164" formatCode="[Red]yyyy-mm-dd"/></numFmts>'
      + '<cellXfs count="4"><xf/><xf numFmtId="164"/><xf numFmtId="46"/><xf numFmtId="18"/></cellXfs>',
  });
  const rows = await page.evaluate(async bytes => {
    const workbook = await window.TestCanevifExcel.openExcelWorkbook(Uint8Array.from(bytes), new AbortController().signal);
    return workbook.readSheet('1').rows;
  }, Array.from(source));
  expect(rows).toEqual([['1904-01-01', '36:00:00', '12:00:00', 'FALSE', '2026-11-30T08:30:01Z']]);
});

test('Excel garde les zéros des codes et le pourcentage, et écarte ce qui est masqué en le comptant', async ({ page }) => {
  const cell = (ref, value, style = 0) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  const source = syntheticXlsx({
    sheets: [
      { name: 'Clients', cols: '<col min="2" max="3" hidden="1"/><col min="5" max="5" width="9"/><col min="7" max="16384" hidden="1"/>',
        rows: '<row r="2">' + cell('A2', 1000, 1) + cell('B2', 7) + cell('D2', 612345678, 2) + cell('E2', 0.075, 3) + cell('F2', 0.5, 4) + '</row>'
          + '<row r="3" hidden="1">' + cell('A3', 2) + '</row><row r="4" hidden="1"/><row r="5" hidden="true">' + cell('A5', 3) + '<c r="D5"><f>1+1</f></c></row>'
          + '<row r="6">' + cell('A6', 75011, 1) + cell('D6', 12.5) + cell('H6', 9) + '</row>' },
      { name: 'Tout masqué', rows: '<row r="1" hidden="1">' + cell('A1', 1) + '</row>' },
      { name: 'Brouillon', state: 'hidden', rows: tiny },
    ],
    styles: '<numFmts count="3"><numFmt numFmtId="164" formatCode="00000"/><numFmt numFmtId="165" formatCode="0#&quot; &quot;##&quot; &quot;##&quot; &quot;##&quot; &quot;##"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts>'
      + '<cellXfs count="5"><xf/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/><xf numFmtId="9"/></cellXfs>',
  });
  const read = await page.evaluate(async bytes => {
    const workbook = await window.TestCanevifExcel.openExcelWorkbook(Uint8Array.from(bytes), new AbortController().signal);
    let refusal;
    try { workbook.readSheet('2'); } catch (error) { refusal = error.message; }
    return { hidden: workbook.hiddenSheets, names: workbook.sheets.map(({ name }) => name), sheet: workbook.readSheet('1'), refusal };
  }, Array.from(source));
  expect(read.names).toEqual(['Clients', 'Tout masqué']);
  expect(read.hidden).toBe(1);
  expect(read.sheet.rows).toEqual([['01000', '06 12 34 56 78', expect.stringMatching(/^7[,.]5 ?%$/u), expect.stringMatching(/^50 ?%$/u)], ['75011', '12.5', '', '']]);
  expect(read.sheet).toMatchObject({ hiddenRows: 2, hiddenColumns: 2, uncachedFormulas: 0 });
  expect(read.refusal).toMatch(/masqué/u);
});

test('Excel importe une petite feuille à côté d’une longue, dont les textes partagés dépassent 512 Kio', async ({ page }) => {
  const source = syntheticXlsx({ sheets: [{ name: 'Synthèse', rows: '<row r="1"><c r="A1" t="s"><v>7999</v></c></row>' }],
    shared: Array.from({ length: 8000 }, (_, index) => `<si><t>${`${index} rue des Peupliers, bâtiment ${index * 7} `.padEnd(70, 'x')}</t></si>`).join('') });
  const rows = await page.evaluate(async bytes => (await window.TestCanevifExcel.openExcelWorkbook(Uint8Array.from(bytes), new AbortController().signal)).readSheet('1').rows, Array.from(source));
  expect(rows[0][0]).toMatch(/^7999 rue des Peupliers/u);
});

test('Excel rejette les éléments ambigus, actifs et hors capacité', async ({ page }) => {
  const cases = [
    [ordinary('<row><c r="A1"><v>1</v></c><c r="A1"><v>2</v></c></row>'), /adresses.*répétées/u],
    [ordinary('<row r="2"><c r="A1"><v>1</v></c></row>'), /adresses.*incohérentes/u],
    [ordinary(tiny + '<row r="101"><c r="A101"><v>2</v></c></row>'), /100 lignes/u],
    [ordinary('<row><c r="A1"><v>1</v></c><c r="AA1"><v>2</v></c></row>'), /26 colonnes/u],
    [ordinary('<row><c r="XFE1"><v>1</v></c></row>'), /invalide/u],
    [ordinary('<row><c t="b"><v>2</v></c></row>'), /booléenne/u],
    [ordinary('<row><c t="d"><v>2023-02-29</v></c></row>'), /date Excel/u],
    [ordinary('<row><c t="inlineStr"><is><t>' + 'x'.repeat(1025) + '</t></is></c></row>'), /1024 caractères/u],
    [ordinary('<row><c t="s"><v>7</v></c></row>'), /chaînes partagées.*manquantes/u],
    [ordinary('<row r="1"><c r="A1"/></row>'), /feuille Excel est vide/u],
    [ordinary(tiny).slice(0, -7), /incomplet ou invalide/u],
    [syntheticXlsx({ sheets: [{ name: 'Mesures', rows: tiny }, { name: 'mesures', rows: tiny }] }), /dupliqué/u],
    [syntheticXlsx({ sheets: Array.from({ length: 33 }, (_, n) => ({ name: 'Mesures ' + n, rows: tiny })) }), /32 feuilles/u],
    [syntheticXlsx({ sheets: [{ name: 'Feuille', rows: tiny }], overrides: { 'xl/worksheets/sheet1.xml': null } }), /invalide/u],
    [syntheticXlsx({ sheets: [{ name: 'Feuille', rows: tiny }], overrides: { 'xl/vbaProject.bin': new Uint8Array() } }), /macro/u],
    [syntheticXlsx({ sheets: [{ name: 'Feuille', rows: tiny }], overrides: { 'xl/workbook.xml': '<!DOCTYPE workbook><workbook/>' } }), /déclarations XML actives/u],
  ];
  const messages = await page.evaluate(async inputs => {
    const parser = window.TestCanevifExcel;
    const errors = [];
    for (const bytes of inputs) {
      try {
        const workbook = await parser.openExcelWorkbook(Uint8Array.from(bytes), new AbortController().signal);
        workbook.readSheet('1');
        errors.push(null);
      } catch (error) { errors.push(error.message); }
    }
    return errors;
  }, cases.map(([bytes]) => Array.from(bytes)));
  cases.forEach(([, pattern], index) => expect(messages[index], 'Archive ' + (index + 1)).toMatch(pattern));
});

test('Excel borne les octets compressés, décompressés et les documents XML sélectionnés', async ({ page }) => {
  const bytes = ordinary(tiny);
  const declared = bytes.slice();
  const view = new DataView(declared.buffer, declared.byteOffset, declared.byteLength);
  const directory = view.getUint32(declared.length - 6, true);
  view.setUint32(directory + 24, 64 * 1024 ** 2 + 1, true);
  view.setUint32(view.getUint32(directory + 42, true) + 22, 64 * 1024 ** 2 + 1, true);
  const broadXml = ordinary(tiny + '<!--' + 'x'.repeat(512 * 1_024) + '-->');
  const verdict = await page.evaluate(async ({ claimed, part }) => {
    const parser = window.TestCanevifExcel;
    async function rejection(buffer, read = false, aborted = false) {
      const controller = new AbortController();
      if (aborted) controller.abort(new Error('Lecture annulée'));
      try {
        const workbook = await parser.openExcelWorkbook(buffer, controller.signal);
        if (read) workbook.readSheet('1');
        return null;
      } catch (error) { return error.message; }
    }
    return {
      compressed: await rejection(new Uint8Array(32 * 1024 ** 2 + 1)),
      expanded: await rejection(Uint8Array.from(claimed)),
      worksheet: await rejection(Uint8Array.from(part), true),
      cancelled: await rejection(Uint8Array.of(), false, true),
    };
  }, { claimed: Array.from(declared), part: Array.from(broadXml) });
  expect(verdict.compressed).toMatch(/32 Mio/u);
  expect(verdict.expanded).toMatch(/64 Mio/u);
  expect(verdict.worksheet).toMatch(/dépasse la taille/u);
  expect(verdict.cancelled).toBe('Lecture annulée');
});
